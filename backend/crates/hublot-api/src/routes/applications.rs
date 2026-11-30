//! CRUD des candidatures (contrat, section 4.5).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use hublot_core::ai::tasks;
use hublot_core::domain::Page;
use hublot_core::domain::application::{
    Application, ApplicationPatch, ApplicationQuery, NewApplication,
};
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// `GET /api/applications?status=&contract_type=&q=&sort=&limit=&offset=`.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<ApplicationQuery>,
) -> ApiResult<Json<Page<Application>>> {
    Ok(Json(
        repo::applications::list(&state.pool, auth_user.id(), &query).await?,
    ))
}

/// `POST /api/applications` → `201`.
pub async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewApplication>,
) -> ApiResult<(StatusCode, Json<Application>)> {
    let fields = input.validate()?;
    let application = repo::applications::create(&state.pool, auth_user.id(), &fields).await?;
    Ok((StatusCode::CREATED, Json(application)))
}

/// `GET /api/applications/{id}`.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<Application>> {
    Ok(Json(
        repo::applications::get(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/applications/{id}` : mise à jour partielle.
pub async fn patch(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<ApplicationPatch>,
) -> ApiResult<Json<Application>> {
    let current = repo::applications::get(&state.pool, auth_user.id(), id).await?;
    let fields = patch.apply(&current)?;
    Ok(Json(
        repo::applications::update(&state.pool, auth_user.id(), id, &fields).await?,
    ))
}

/// `DELETE /api/applications/{id}` → `204` (notes et entretiens liés détachés).
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::applications::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/applications/{id}/analyze` 🤖 : analyse IA de l'offre par
/// rapport au profil ; renvoie la candidature avec `match_analysis` rempli.
pub async fn analyze(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<Application>> {
    Ok(Json(
        tasks::analyze_application(&state.pool, &state.ai, &auth_user.user, id).await?,
    ))
}
