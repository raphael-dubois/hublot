//! Filtres enregistrés des candidatures (contrat, section 4.5).

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, patch};
use axum::{Json, Router};
use hublot_core::domain::Page;
use hublot_core::domain::application_filter::ApplicationFilter;
use hublot_core::domain::saved_filter::{SavedFilter, SavedFilterFields, SavedFilterInput};
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, repo};

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody, ResourceId, parse_query};
use crate::state::AppState;

/// Routes des filtres enregistrés.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/saved-filters", get(list).post(create))
        .route("/api/saved-filters/{id}", patch(update).delete(remove))
}

/// `GET /api/saved-filters`, par ordre alphabétique.
async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Page<SavedFilter>>> {
    let items = repo::saved_filters::list(&state.pool, auth_user.id()).await?;
    let total = items.len() as i64;
    Ok(Json(Page { items, total }))
}

/// `POST /api/saved-filters` → `201`.
async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<SavedFilterInput>,
) -> ApiResult<(StatusCode, Json<SavedFilter>)> {
    let fields = check(input, None)?;
    let filter = repo::saved_filters::create(&state.pool, auth_user.id(), &fields).await?;
    Ok((StatusCode::CREATED, Json(filter)))
}

/// `PATCH /api/saved-filters/{id}` : nouveau nom, nouveaux critères.
async fn update(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(input): JsonBody<SavedFilterInput>,
) -> ApiResult<Json<SavedFilter>> {
    let current = repo::saved_filters::get(&state.pool, auth_user.id(), id).await?;
    let fields = check(input, Some(&current))?;
    Ok(Json(
        repo::saved_filters::update(&state.pool, auth_user.id(), id, &fields).await?,
    ))
}

/// `DELETE /api/saved-filters/{id}` → `204`.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::saved_filters::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Vérifie la saisie, puis lit `query` exactement comme `GET /api/applications` :
/// un filtre enregistré est donc toujours valable, et ne contient rien d'autre
/// que des filtres et un tri.
fn check(input: SavedFilterInput, current: Option<&SavedFilter>) -> ApiResult<SavedFilterFields> {
    let fields = input.validate(current)?;
    let only_filters = form_urlencoded::parse(fields.query.as_bytes())
        .all(|(name, _)| ApplicationFilter::PARAMS.contains(&name.as_ref()));
    if !only_filters || parse_query::<ApplicationFilter>(&fields.query).is_err() {
        return Err(ApiError(CoreError::field("query", msg::INVALID_FILTER)));
    }
    Ok(fields)
}
