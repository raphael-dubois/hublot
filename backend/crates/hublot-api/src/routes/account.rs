//! Mot de passe et données personnelles (contrat, sections 4.2 et 4.11).

use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum_extra::extract::cookie::CookieJar;
use hublot_core::domain::user::{DeleteAccountInput, PasswordChangeInput};
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, account, auth, repo};

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody};
use crate::session;
use crate::state::AppState;

/// `POST /api/auth/password` → `204`. Le mot de passe actuel est exigé quand
/// le compte en a un ; les autres sessions de l'utilisateur sont fermées.
pub async fn change_password(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<PasswordChangeInput>,
) -> ApiResult<StatusCode> {
    let change = input.validate(auth_user.user.has_password)?;
    if let Some(current) = change.current_password {
        let stored = repo::users::find_password_hash(&state.pool, auth_user.id())
            .await?
            .ok_or_else(|| CoreError::Internal("password hash disappeared".to_owned()))?;
        let valid = state
            .password_gate
            .run_blocking(move || Ok(auth::verify_password(&current, &stored)))
            .await?;
        if !valid {
            return Err(CoreError::field("current_password", msg::CURRENT_PASSWORD_WRONG).into());
        }
    }
    let new_password = change.new_password;
    let hash = state
        .password_gate
        .run_blocking(move || auth::hash_password(&new_password))
        .await?;
    repo::users::update_password_hash(&state.pool, auth_user.id(), &hash).await?;
    repo::sessions::delete_others(&state.pool, auth_user.id(), &auth_user.token_hash).await?;
    tracing::info!(user_id = %auth_user.id(), "password changed, other sessions closed");
    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/account/export` : fichier JSON avec toutes les données de
/// l'utilisateur (sans hash de mot de passe ni clé IA). Tout le compte passe en
/// mémoire : quelques exports à la fois, les autres attendent leur tour.
pub async fn export(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<Response> {
    let _place = state.export_gate.enter().await?;
    let export = account::export(&state.pool, &auth_user.user).await?;
    let body = serde_json::to_vec_pretty(&export)
        .map_err(|err| ApiError(CoreError::Internal(format!("export serialization: {err}"))))?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"hublot-export.json\"",
            ),
        ],
        body,
    )
        .into_response())
}

/// `DELETE /api/account` avec `{ "confirm": "SUPPRIMER" }` → `204` : le compte
/// et toutes ses données sont supprimés (cascade), le cookie est effacé.
pub async fn delete_account(
    State(state): State<AppState>,
    jar: CookieJar,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<DeleteAccountInput>,
) -> ApiResult<(CookieJar, StatusCode)> {
    input.validate()?;
    repo::users::delete(&state.pool, auth_user.id()).await?;
    tracing::info!(user_id = %auth_user.id(), "account deleted");
    Ok((
        jar.add(session::removal_cookie(&state.config)),
        StatusCode::NO_CONTENT,
    ))
}
