//! CRUD des candidatures (contrat, section 4.5).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use hublot_core::ai::tasks;
use hublot_core::domain::Pagination;
use hublot_core::domain::application::{Application, ApplicationPatch, NewApplication};
use hublot_core::domain::application_filter::{
    ApplicationFacets, ApplicationFilter, ApplicationListParams, ApplicationView,
};
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// `GET /api/applications` : filtres et tri dans [`ApplicationFilter`], candidatures
/// complètes ou, avec `view=summary`, sans leurs textes longs.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(filter): QueryParams<ApplicationFilter>,
    QueryParams(params): QueryParams<ApplicationListParams>,
) -> ApiResult<Response> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    let page = Pagination::new(params.limit, params.offset);
    Ok(match params.view {
        Some(ApplicationView::Summary) => {
            Json(repo::applications::list_summaries(pool, user_id, &filter, page).await?)
                .into_response()
        }
        None => Json(repo::applications::list(pool, user_id, &filter, page).await?).into_response(),
    })
}

/// `GET /api/applications/facets` : nombre de candidatures derrière chaque
/// choix, avec les mêmes filtres que la liste.
pub async fn facets(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(filter): QueryParams<ApplicationFilter>,
) -> ApiResult<Json<ApplicationFacets>> {
    Ok(Json(
        repo::applications::facets(&state.pool, auth_user.id(), &filter).await?,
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
