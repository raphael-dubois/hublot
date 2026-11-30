//! Table `sessions` : sessions côté serveur, identifiées par le hash du jeton.

use chrono::{DateTime, Utc};
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::user::User;
use crate::error::CoreResult;
use crate::repo::users::user_columns;

/// Enregistre une nouvelle session.
pub async fn create(
    executor: impl PgExecutor<'_>,
    token_hash: &[u8],
    user_id: Uuid,
    expires_at: DateTime<Utc>,
) -> CoreResult<()> {
    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)")
        .bind(token_hash)
        .bind(user_id)
        .bind(expires_at)
        .execute(executor)
        .await?;
    Ok(())
}

/// Utilisateur d'une session encore valide (non expirée), sinon `None`.
pub async fn find_user(pool: &PgPool, token_hash: &[u8]) -> CoreResult<Option<User>> {
    Ok(sqlx::query_as::<_, User>(concat!(
        "SELECT ",
        user_columns!(),
        " FROM users WHERE id = \
         (SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now())"
    ))
    .bind(token_hash)
    .fetch_optional(pool)
    .await?)
}

/// Supprime une session (déconnexion).
pub async fn delete(pool: &PgPool, token_hash: &[u8]) -> CoreResult<()> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}

/// Supprime toutes les sessions d'un utilisateur sauf la session courante
/// (après un changement de mot de passe).
pub async fn delete_others(pool: &PgPool, user_id: Uuid, keep_token_hash: &[u8]) -> CoreResult<()> {
    sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2")
        .bind(user_id)
        .bind(keep_token_hash)
        .execute(pool)
        .await?;
    Ok(())
}

/// Nettoie les sessions expirées d'un utilisateur (appelé à la connexion).
pub async fn delete_expired_for_user(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}
