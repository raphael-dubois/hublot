//! Lecture d'une annonce collée et candidatures semblables (contrat, section 4.5).

use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};
use hublot_core::ai::offer_reading::{self, ExtractedOffer, OfferText};
use hublot_core::domain::Page;
use hublot_core::domain::application::ApplicationSummary;
use hublot_core::domain::similar::SimilarQuery;
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams};
use crate::state::AppState;

/// Routes qui aident à remplir une candidature.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/applications/extract", post(extract))
        .route("/api/applications/similar", get(similar))
}

/// `POST /api/applications/extract` 🤖 : relève les informations d'une annonce.
/// Rien n'est enregistré.
async fn extract(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<OfferText>,
) -> ApiResult<Json<ExtractedOffer>> {
    Ok(Json(
        offer_reading::read_offer(&state.pool, &state.ai, auth_user.id(), input).await?,
    ))
}

/// `GET /api/applications/similar?company=&job_title=&offer_url=`.
async fn similar(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<SimilarQuery>,
) -> ApiResult<Json<Page<ApplicationSummary>>> {
    Ok(Json(
        repo::similar::find(&state.pool, auth_user.id(), &query).await?,
    ))
}
