//! Profil, compte et onboarding (contrat, section 4.3).

use axum::Json;
use axum::extract::State;
use hublot_core::domain::profile::{Profile, ProfileInput};
use hublot_core::domain::user::{AccountPatch, User};
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody};
use crate::state::AppState;

/// `GET /api/profile`.
pub async fn get_profile(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Profile>> {
    Ok(Json(
        repo::profiles::get(&state.pool, auth_user.id()).await?,
    ))
}

/// `PUT /api/profile` : remplacement complet du profil.
pub async fn put_profile(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<ProfileInput>,
) -> ApiResult<Json<Profile>> {
    let profile = input.validate()?;
    Ok(Json(
        repo::profiles::replace(&state.pool, auth_user.id(), &profile).await?,
    ))
}

/// `PATCH /api/account` : modifie le nom affiché.
pub async fn patch_account(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(patch): JsonBody<AccountPatch>,
) -> ApiResult<Json<User>> {
    match patch.validate()? {
        Some(display_name) => Ok(Json(
            repo::users::update_display_name(&state.pool, auth_user.id(), &display_name).await?,
        )),
        None => Ok(Json(auth_user.user)),
    }
}

/// `POST /api/onboarding/complete`.
pub async fn complete_onboarding(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<User>> {
    Ok(Json(
        repo::users::complete_onboarding(&state.pool, auth_user.id()).await?,
    ))
}
