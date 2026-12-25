//! Table `offer_comparisons` : avis de Hublot sur deux candidatures, toujours
//! filtrés par `user_id`. Une ligne par paire.

use sqlx::PgPool;
use sqlx::types::Json;
use uuid::Uuid;

use crate::domain::offer_comparison::{OfferComparison, OfferPair};
use crate::error::{CoreError, CoreResult};
use crate::repo::storage::AccountWrite;

/// Les comparaisons d'une personne. `outdated` se calcule à la lecture : rien à
/// tenir à jour quand une candidature change. `greatest` ignore les `NULL`.
macro_rules! select_comparisons {
    () => {
        "SELECT first_id, second_id, preferred_id, summary, points, questions, compared_at, \
         EXISTS (SELECT 1 FROM applications \
                 WHERE applications.id IN (first_id, second_id) \
                 AND greatest(updated_at, (match_analysis ->> 'analyzed_at')::timestamptz) \
                     > compared_at) AS outdated \
         FROM offer_comparisons WHERE offer_comparisons.user_id = $1"
    };
}

/// L'avis enregistré sur ces deux candidatures, s'il existe.
pub async fn get(
    pool: &PgPool,
    user_id: Uuid,
    pair: OfferPair,
) -> CoreResult<Option<OfferComparison>> {
    Ok(sqlx::query_as(concat!(
        select_comparisons!(),
        " AND first_id = $2 AND second_id = $3"
    ))
    .bind(user_id)
    .bind(pair.first)
    .bind(pair.second)
    .fetch_optional(pool)
    .await?)
}

/// Tous les avis de la personne, du plus ancien au plus récent (export RGPD).
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<OfferComparison>> {
    Ok(sqlx::query_as(concat!(
        select_comparisons!(),
        " ORDER BY compared_at, first_id, second_id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Enregistre un avis à la place du précédent. `404 NOT_FOUND` si l'une des deux
/// candidatures a été supprimée pendant que l'IA écrivait.
pub async fn save(pool: &PgPool, user_id: Uuid, comparison: &OfferComparison) -> CoreResult<()> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    sqlx::query(
        "INSERT INTO offer_comparisons \
         (user_id, first_id, second_id, preferred_id, summary, points, questions, compared_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) \
         ON CONFLICT (first_id, second_id) DO UPDATE SET \
         preferred_id = EXCLUDED.preferred_id, summary = EXCLUDED.summary, \
         points = EXCLUDED.points, questions = EXCLUDED.questions, \
         compared_at = EXCLUDED.compared_at",
    )
    .bind(user_id)
    .bind(comparison.first_id)
    .bind(comparison.second_id)
    .bind(comparison.preferred_id)
    .bind(&comparison.summary)
    .bind(Json(&comparison.points))
    .bind(&comparison.questions)
    .bind(comparison.compared_at)
    .execute(&mut *write.tx)
    .await
    .map_err(application_deleted)?;
    write.commit().await
}

/// Traduit le refus d'une clé étrangère : la candidature n'existe plus.
fn application_deleted(err: sqlx::Error) -> CoreError {
    match &err {
        sqlx::Error::Database(db) if db.is_foreign_key_violation() => CoreError::NotFound,
        _ => CoreError::Database(err),
    }
}
