//! Table `notifications` : ce que Hublot a à dire à la personne. Tout est filtré par
//! `user_id`, sauf la purge et la liste à porter sur les téléphones, qui servent tous
//! les comptes.

use sqlx::{PgConnection, PgPool};
use time::{OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::notification::{NewNotification, News, Notification};
use crate::error::CoreResult;

/// Notifications montrées : les plus récentes.
const RECENT: i64 = 30;
/// Durée de vie d'une notification, en jours.
const KEPT_DAYS: i64 = 60;
/// Au-delà, une nouvelle n'en est plus une : elle ne fait plus vibrer un téléphone.
const PUSHED_WITHIN_HOURS: i64 = 24;
/// Nouvelles portées par passage du facteur : les autres partent au suivant.
const PUSHES_PER_PASS: i64 = 50;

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
    now: OffsetDateTime,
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
        "INSERT INTO notifications (id, user_id, kind, title, body, link, count, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) \
         RETURNING id, kind, title, body, link, created_at, read_at",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(new.kind)
    .bind(&new.title)
    .bind(&new.body)
    .bind(&new.link)
    .bind(new.count)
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

/// Nouvelles à porter sur un téléphone, dans tous les comptes : non lues, récentes, et
/// arrivées après l'inscription d'un appareil qui n'est pas en pause.
pub async fn list_to_push(pool: &PgPool, now: OffsetDateTime) -> CoreResult<Vec<News>> {
    Ok(sqlx::query_as(
        "SELECT id, user_id, kind, title, body, link, count, created_at FROM notifications n \
         WHERE pushed_at IS NULL AND read_at IS NULL AND created_at > $2 \
         AND EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = n.user_id \
             AND d.created_at < n.created_at AND (d.retry_at IS NULL OR d.retry_at <= $1)) \
         ORDER BY created_at, id LIMIT $3",
    )
    .bind(now)
    .bind(now - SignedDuration::hours(PUSHED_WITHIN_HOURS))
    .bind(PUSHES_PER_PASS)
    .fetch_all(pool)
    .await?)
}

/// Note quand la nouvelle est partie sur les téléphones ; `None` si elle est à refaire.
pub async fn note_push(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    pushed_at: Option<OffsetDateTime>,
) -> CoreResult<()> {
    sqlx::query("UPDATE notifications SET pushed_at = $3 WHERE id = $2 AND user_id = $1")
        .bind(user_id)
        .bind(id)
        .bind(pushed_at)
        .execute(pool)
        .await?;
    Ok(())
}

/// Nouvelles de l'e-mail du matin, la plus récente d'abord : non lues, jamais envoyées,
/// et arrivées depuis que la personne a activé ses e-mails.
pub async fn list_to_mail(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<News>> {
    Ok(sqlx::query_as(
        "SELECT n.id, n.user_id, n.kind, n.title, n.body, n.link, n.count, n.created_at \
         FROM notifications n JOIN email_alerts a ON a.user_id = n.user_id \
         WHERE n.user_id = $1 AND n.read_at IS NULL AND n.emailed_at IS NULL \
         AND n.created_at > a.enabled_at ORDER BY n.created_at DESC, n.id LIMIT $2",
    )
    .bind(user_id)
    .bind(RECENT)
    .fetch_all(pool)
    .await?)
}

/// Ces nouvelles sont parties par e-mail.
pub async fn note_mail(
    pool: &PgPool,
    user_id: Uuid,
    ids: &[Uuid],
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query("UPDATE notifications SET emailed_at = $3 WHERE user_id = $1 AND id = ANY($2)")
        .bind(user_id)
        .bind(ids)
        .bind(now)
        .execute(pool)
        .await?;
    Ok(())
}

/// Efface les notifications trop anciennes, dans tous les comptes.
pub async fn forget_old(pool: &PgPool, now: OffsetDateTime) -> CoreResult<()> {
    sqlx::query("DELETE FROM notifications WHERE created_at < $1")
        .bind(now - SignedDuration::days(KEPT_DAYS))
        .execute(pool)
        .await?;
    Ok(())
}
