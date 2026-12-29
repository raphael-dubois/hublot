//! Recevoir ses alertes ailleurs que dans Hublot (contrat, section 4.17).

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use hublot_core::domain::alert_settings::{
    AlertSettings, CodeInput, DeviceInput, EmailAlertsInput,
};
use hublot_core::domain::user::User;
use hublot_core::{alert_settings, repo};
use time::OffsetDateTime;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, ResourceId};
use crate::state::AppState;

/// Routes des réglages d'alertes.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/alerts", get(settings))
        .route("/api/alerts/email", put(switch_email))
        .route("/api/alerts/email/confirm", post(confirm_email))
        .route("/api/alerts/devices", post(add_device))
        .route("/api/alerts/devices/{id}", delete(remove_device))
}

/// `GET /api/alerts` : où la personne reçoit ses alertes.
async fn settings(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<AlertSettings>> {
    current(&state, &auth_user.user).await
}

/// `PUT /api/alerts/email` : active ou coupe les e-mails. La première fois, un code part.
async fn switch_email(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<EmailAlertsInput>,
) -> ApiResult<Json<AlertSettings>> {
    let _place = state.alert_gate.enter().await?;
    alert_settings::switch_email(
        &state.pool,
        state.mailer.as_deref(),
        &state.secrets,
        &auth_user.user,
        input.enabled,
        OffsetDateTime::now_utc(),
    )
    .await?;
    current(&state, &auth_user.user).await
}

/// `POST /api/alerts/email/confirm` : la personne recopie le code reçu.
async fn confirm_email(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<CodeInput>,
) -> ApiResult<Json<AlertSettings>> {
    let code = input.validate()?;
    alert_settings::confirm_email(
        &state.pool,
        &state.secrets,
        &auth_user.user,
        &code,
        OffsetDateTime::now_utc(),
    )
    .await?;
    current(&state, &auth_user.user).await
}

/// `POST /api/alerts/devices` → `201` : ce téléphone recevra les alertes.
async fn add_device(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<DeviceInput>,
) -> ApiResult<(StatusCode, Json<AlertSettings>)> {
    let device = input.validate()?;
    let _place = state.alert_gate.enter().await?;
    alert_settings::add_device(
        &state.pool,
        &state.pusher,
        auth_user.id(),
        &device,
        OffsetDateTime::now_utc(),
    )
    .await?;
    Ok((StatusCode::CREATED, current(&state, &auth_user.user).await?))
}

/// `DELETE /api/alerts/devices/{id}` → `204` : cet appareil ne reçoit plus rien.
async fn remove_device(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::push::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Réglages à jour, renvoyés par chaque route.
async fn current(state: &AppState, user: &User) -> ApiResult<Json<AlertSettings>> {
    let available = state.mailer.is_some();
    let settings = alert_settings::get(
        &state.pool,
        &state.pusher,
        available,
        user,
        OffsetDateTime::now_utc(),
    )
    .await?;
    Ok(Json(settings))
}
