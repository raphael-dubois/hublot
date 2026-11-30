//! Réglages IA (contrat, section 4.4) : clé Hublot, clé personnelle, quota.

use axum::Json;
use axum::extract::State;
use hublot_core::domain::ai::{AiSettings, AiSettingsInput};

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody};
use crate::state::AppState;

/// `GET /api/ai/settings`.
pub async fn get_settings(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<AiSettings>> {
    Ok(Json(state.ai.settings(&state.pool, auth_user.id()).await?))
}

/// `PUT /api/ai/settings` : `{ "provider": "hublot" }` ou
/// `{ "provider": "own_key", "api_key": "AIza..." }`. La clé est testée
/// auprès de Google avant d'être enregistrée chiffrée ; elle n'est jamais
/// renvoyée (seulement `key_last4`).
pub async fn put_settings(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<AiSettingsInput>,
) -> ApiResult<Json<AiSettings>> {
    Ok(Json(
        state
            .ai
            .update_settings(&state.pool, auth_user.id(), input)
            .await?,
    ))
}

/// `DELETE /api/ai/settings/key` : supprime la clé et revient à la clé Hublot.
pub async fn delete_key(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<AiSettings>> {
    Ok(Json(
        state.ai.delete_key(&state.pool, auth_user.id()).await?,
    ))
}
