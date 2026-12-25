//! Table `application_messages` : messages prêts à envoyer, toujours filtrés par
//! `user_id`.

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::application_message::{ApplicationMessage, MessageText};
use crate::domain::{MessageKind, Page, Pagination};
use crate::error::{CoreError, CoreResult};
use crate::repo::storage::AccountWrite;

macro_rules! message_columns {
    () => {
        "id, application_id, kind, subject, body, created_at, updated_at"
    };
}

/// Messages d'une candidature, du plus récent au plus ancien.
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
    page: Pagination,
) -> CoreResult<Page<ApplicationMessage>> {
    let total = sqlx::query_scalar(
        "SELECT count(*) FROM application_messages WHERE user_id = $1 AND application_id = $2",
    )
    .bind(user_id)
    .bind(application_id)
    .fetch_one(pool)
    .await?;
    let items = sqlx::query_as(concat!(
        "SELECT ",
        message_columns!(),
        " FROM application_messages WHERE user_id = $1 AND application_id = $2 \
         ORDER BY created_at DESC, id LIMIT $3 OFFSET $4"
    ))
    .bind(user_id)
    .bind(application_id)
    .bind(page.limit)
    .bind(page.offset)
    .fetch_all(pool)
    .await?;
    Ok(Page { items, total })
}

/// Tous les messages de la personne (export RGPD).
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<ApplicationMessage>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        message_columns!(),
        " FROM application_messages WHERE user_id = $1 ORDER BY created_at DESC, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Dernier message d'un type pour une candidature (`None` s'il n'y en a pas).
pub async fn latest(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
    kind: MessageKind,
) -> CoreResult<Option<ApplicationMessage>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        message_columns!(),
        " FROM application_messages WHERE user_id = $1 AND application_id = $2 AND kind = $3 \
         ORDER BY created_at DESC, id LIMIT 1"
    ))
    .bind(user_id)
    .bind(application_id)
    .bind(kind)
    .fetch_optional(pool)
    .await?)
}

/// Un message de la personne, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<ApplicationMessage> {
    sqlx::query_as(concat!(
        "SELECT ",
        message_columns!(),
        " FROM application_messages WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Ajoute un message. La candidature est relue dans la même requête : elle a pu
/// être supprimée pendant que l'IA écrivait (`404 NOT_FOUND`).
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
    kind: MessageKind,
    text: &MessageText,
) -> CoreResult<ApplicationMessage> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let message = sqlx::query_as(concat!(
        "INSERT INTO application_messages (id, user_id, application_id, kind, subject, body) \
         SELECT $1, user_id, id, $4, $5, $6 FROM applications WHERE id = $3 AND user_id = $2 \
         RETURNING ",
        message_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(application_id)
    .bind(kind)
    .bind(&text.subject)
    .bind(&text.body)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(message)
}

/// Enregistre l'objet et le corps (après un PATCH appliqué en mémoire).
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    text: &MessageText,
) -> CoreResult<ApplicationMessage> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let message = sqlx::query_as(concat!(
        "UPDATE application_messages SET subject = $3, body = $4, updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        message_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(&text.subject)
    .bind(&text.body)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(message)
}

/// Supprime un message, sinon `404 NOT_FOUND`.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM application_messages WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}
