//! Progression et bilan de la recherche (contrat, section 4.10).

use axum::Json;
use axum::extract::State;
use hublot_core::domain::interview::Progress;
use hublot_core::domain::search_review::SearchReview;
use hublot_core::interview::engine;
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::AuthUser;
use crate::state::AppState;

/// `GET /api/stats/progress` : scores des simulations terminées, moyennes par
/// critère et tendance.
pub async fn progress(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Progress>> {
    Ok(Json(engine::progress(&state.pool, auth_user.id()).await?))
}

/// `GET /api/stats/search` : quelles candidatures obtiennent un entretien.
pub async fn search(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<SearchReview>> {
    let sent = repo::applications::list_sent(&state.pool, auth_user.id()).await?;
    Ok(Json(SearchReview::new(&sent)))
}
