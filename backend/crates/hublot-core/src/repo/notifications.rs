//! Table `notifications` : ce que Hublot a à dire à la personne. Tout est filtré par
//! `user_id`, sauf la purge.

use chrono::{DateTime, Duration, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::domain::notification::{NewNotification, Notification};
use crate::error::CoreResult;

/// Notifications montrées : les plus récentes.
const RECENT: i64 = 30;
/// Durée de vie d'une notification, en jours.
const KEPT_DAYS: i64 = 60;

/// Notifications de la personne, la plus récente d'abord.
pub async fn list_recent(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Notification>> {
    list(pool, user_id, RECENT).await
}

/// Les mêmes, sans limite (export RGPD).
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Notification>> {
    list(pool, user_id, i64::MAX).await
}

async fn list(pool: &PgPool, user_id: Uuid, limit: i64) -> CoreResult<Vec<Notification>> {
    Ok(sqlx::query_as(
        "SELECT id, kind, title, body, link, created_at, read_at FROM notifications \
         WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT $2",
    )
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Nombre de notifications non lues.
pub async fn count_unread(pool: &PgPool, user_id: Uuid) -> CoreResult<i64> {
    Ok(sqlx::query_scalar(
        "SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?)
}

/// Écrit une notification, dans la transaction de ce qu'elle annonce. S'il en reste
/// une non lue sur le même sujet, pour la même page, elle prend sa place : la personne
/// trouve une nouvelle à jour, pas une pile.
pub async fn write(
    connection: &mut PgConnection,
    user_id: Uuid,
    new: &NewNotification,
    now: DateTime<Utc>,
) -> CoreResult<Notification> {
    sqlx::query(
        "DELETE FROM notifications \
         WHERE user_id = $1 AND kind = $2 AND link = $3 AND read_at IS NULL",
    )
    .bind(user_id)
    .bind(new.kind)
    .bind(&new.link)
    .execute(&mut *connection)
    .await?;
    Ok(sqlx::query_as(
        "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         RETURNING id, kind, title, body, link, created_at, read_at",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(new.kind)
    .bind(&new.title)
    .bind(&new.body)
    .bind(&new.link)
    .bind(now)
    .fetch_one(connection)
    .await?)
}

/// Marque ces notifications comme lues ; sans liste, toutes.
pub async fn mark_read(pool: &PgPool, user_id: Uuid, ids: Option<&[Uuid]>) -> CoreResult<()> {
    sqlx::query(
        "UPDATE notifications SET read_at = now() \
         WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid[] IS NULL OR id = ANY($2))",
    )
    .bind(user_id)
    .bind(ids)
    .execute(pool)
    .await?;
    Ok(())
}

/// La personne a ouvert cette page : ses notifications sont lues.
pub async fn mark_page_read(pool: &PgPool, user_id: Uuid, link: &str) -> CoreResult<()> {
    sqlx::query(
        "UPDATE notifications SET read_at = now() \
         WHERE user_id = $1 AND link = $2 AND read_at IS NULL",
    )
    .bind(user_id)
    .bind(link)
    .execute(pool)
    .await?;
    Ok(())
}

/// Cette page n'existe plus : ses notifications n'y mènent plus.
pub async fn delete_page(
    connection: &mut PgConnection,
    user_id: Uuid,
    link: &str,
) -> CoreResult<()> {
    sqlx::query("DELETE FROM notifications WHERE user_id = $1 AND link = $2")
        .bind(user_id)
        .bind(link)
        .execute(connection)
        .await?;
    Ok(())
}

/// Efface les notifications trop anciennes, dans tous les comptes.
pub async fn forget_old(pool: &PgPool, now: DateTime<Utc>) -> CoreResult<()> {
    sqlx::query("DELETE FROM notifications WHERE created_at < $1")
        .bind(now - Duration::days(KEPT_DAYS))
        .execute(pool)
        .await?;
    Ok(())
}
