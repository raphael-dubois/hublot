//! Comparaison de deux candidatures (contrat, section 4.5).

use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};
use hublot_core::ai::offer_comparison;
use hublot_core::domain::offer_comparison::{OfferComparison, OfferPair};
use hublot_core::{CoreError, repo};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody, QueryParams};
use crate::state::AppState;

/// Routes de la comparaison.
pub fn routes() -> Router<AppState> {
    Router::new().route("/api/applications/compare", get(saved).post(compare))
}

/// Paramètres de `GET`, dans n'importe quel ordre.
#[derive(Debug, Deserialize)]
struct PairQuery {
    first: Option<Uuid>,
    second: Option<Uuid>,
}

/// Corps de `POST`.
#[derive(Debug, Deserialize)]
struct PairBody {
    first_id: Option<Uuid>,
    second_id: Option<Uuid>,
}

/// Réponse de `GET` : `null` tant que ces deux annonces n'ont pas été comparées.
#[derive(Debug, Serialize)]
struct SavedComparison {
    comparison: Option<OfferComparison>,
}

/// `GET /api/applications/compare?first=&second=`.
async fn saved(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<PairQuery>,
) -> ApiResult<Json<SavedComparison>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    let pair = OfferPair::new(["first", "second"], [query.first, query.second])?;
    for id in [pair.first, pair.second] {
        if !repo::applications::exists(pool, user_id, id).await? {
            return Err(ApiError(CoreError::NotFound));
        }
    }
    let comparison = repo::offer_comparisons::get(pool, user_id, pair).await?;
    Ok(Json(SavedComparison { comparison }))
}

/// `POST /api/applications/compare` 🤖 : un nouvel avis, à la place du précédent.
async fn compare(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(body): JsonBody<PairBody>,
) -> ApiResult<Json<OfferComparison>> {
    let pair = OfferPair::new(["first_id", "second_id"], [body.first_id, body.second_id])?;
    Ok(Json(
        offer_comparison::compare(&state.pool, &state.ai, auth_user.id(), pair).await?,
    ))
}
