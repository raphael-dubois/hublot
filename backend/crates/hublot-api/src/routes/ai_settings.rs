//! Réglages IA (contrat, section 4.4) : la clé Gemini de la personne.

use axum::Json;
use axum::extract::State;
use hublot_core::domain::ai::{AiSettings, AiSettingsInput, AiSettingsPatch};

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

/// `PUT /api/ai/settings` : `{ "provider": "own_key", "api_key": "AIza..." }`. La clé est testée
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

/// `PATCH /api/ai/settings` : `{ "auto_analysis": bool }`, coupe ou rétablit
/// l'IA que l'interface lance sans clic.
pub async fn patch_settings(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(patch): JsonBody<AiSettingsPatch>,
) -> ApiResult<Json<AiSettings>> {
    Ok(Json(
        state
            .ai
            .patch_settings(&state.pool, auth_user.id(), patch)
            .await?,
    ))
}

/// `DELETE /api/ai/settings/key` : supprime la clé (l'IA reste indisponible
/// jusqu'à l'ajout d'une nouvelle clé).
pub async fn delete_key(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<AiSettings>> {
    Ok(Json(
        state.ai.delete_key(&state.pool, auth_user.id()).await?,
    ))
}
