//! Table `saved_filters` : filtres enregistrés, toujours filtrés par `user_id`.

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::saved_filter::{MAX_SAVED_FILTERS, SavedFilter, SavedFilterFields};
use crate::error::{CoreError, CoreResult};
use crate::messages::{error, field};
use crate::repo::storage::AccountWrite;

/// Tous les filtres de la personne, par ordre alphabétique (aussi pour l'export
/// RGPD).
pub async fn list(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<SavedFilter>> {
    Ok(sqlx::query_as(
        "SELECT id, name, query, created_at, updated_at FROM saved_filters \
         WHERE user_id = $1 ORDER BY lower(unaccent(name)), id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Un filtre de la personne, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<SavedFilter> {
    sqlx::query_as(
        "SELECT id, name, query, created_at, updated_at FROM saved_filters \
         WHERE id = $1 AND user_id = $2",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Enregistre un filtre. `409 CONFLICT` si son nom est déjà pris.
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    fields: &SavedFilterFields,
) -> CoreResult<SavedFilter> {
    // Le compte est verrouillé : deux ajouts simultanés ne dépassent pas la limite.
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM saved_filters WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(&mut *write.tx)
        .await?;
    if count >= MAX_SAVED_FILTERS {
        return Err(CoreError::field("name", field::TOO_MANY_SAVED_FILTERS));
    }
    let filter = sqlx::query_as(
        "INSERT INTO saved_filters (id, user_id, name, query) VALUES ($1, $2, $3, $4) \
         RETURNING id, name, query, created_at, updated_at",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&fields.name)
    .bind(&fields.query)
    .fetch_one(&mut *write.tx)
    .await
    .map_err(name_taken)?;
    write.commit().await?;
    Ok(filter)
}

/// Renomme un filtre ou change ses critères.
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    fields: &SavedFilterFields,
) -> CoreResult<SavedFilter> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let filter = sqlx::query_as(
        "UPDATE saved_filters SET name = $3, query = $4, updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING id, name, query, created_at, updated_at",
    )
    .bind(id)
    .bind(user_id)
    .bind(&fields.name)
    .bind(&fields.query)
    .fetch_optional(&mut *write.tx)
    .await
    .map_err(name_taken)?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(filter)
}

/// Supprime un filtre, sinon `404 NOT_FOUND`.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM saved_filters WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Traduit le refus de l'index unique : un seul filtre par nom.
fn name_taken(err: sqlx::Error) -> CoreError {
    match &err {
        sqlx::Error::Database(db) if db.constraint() == Some("saved_filters_name_key") => {
            CoreError::Conflict(error::FILTER_NAME_TAKEN)
        }
        _ => CoreError::Database(err),
    }
}
