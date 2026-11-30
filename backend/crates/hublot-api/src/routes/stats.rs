//! Progression (contrat, section 4.10) : `GET /api/stats/progress`.

use axum::Json;
use axum::extract::State;
use hublot_core::domain::interview::Progress;
use hublot_core::interview::engine;

use crate::error::ApiResult;
use crate::extract::AuthUser;
use crate::state::AppState;

/// Scores des simulations terminées, moyennes par critère et tendance.
pub async fn progress(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Progress>> {
    Ok(Json(engine::progress(&state.pool, auth_user.id()).await?))
}
