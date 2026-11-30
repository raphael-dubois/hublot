//! Entretiens réels déclarés (contrat, section 4.8).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use hublot_core::domain::Page;
use hublot_core::domain::interview::{
    NewRealInterview, RealInterview, RealInterviewFields, RealInterviewPatch, RealInterviewQuery,
};
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, repo};
use uuid::Uuid;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// Entreprise à enregistrer : celle fournie, sinon celle de la candidature
/// liée (qui doit appartenir à l'utilisateur).
async fn resolve_company(
    state: &AppState,
    user_id: Uuid,
    fields: &RealInterviewFields,
    current_company: Option<&str>,
) -> ApiResult<String> {
    let application = match fields.application_id {
        Some(application_id) => Some(
            repo::applications::get(&state.pool, user_id, application_id)
                .await
                .map_err(|_| CoreError::field("application_id", msg::APPLICATION_NOT_FOUND))?,
        ),
        None => None,
    };
    match (&fields.company, application, current_company) {
        (Some(company), _, _) => Ok(company.clone()),
        (None, Some(application), _) => Ok(application.company),
        (None, None, Some(current)) => Ok(current.to_owned()),
        (None, None, None) => {
            Err(CoreError::field("company", msg::COMPANY_REQUIRED_WITHOUT_APPLICATION).into())
        }
    }
}

/// `GET /api/real-interviews?application_id=`, triés par date décroissante.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<RealInterviewQuery>,
) -> ApiResult<Json<Page<RealInterview>>> {
    Ok(Json(
        repo::real_interviews::list(&state.pool, auth_user.id(), &query).await?,
    ))
}

/// `POST /api/real-interviews` → `201`.
pub async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewRealInterview>,
) -> ApiResult<(StatusCode, Json<RealInterview>)> {
    let fields = input.validate()?;
    let company = resolve_company(&state, auth_user.id(), &fields, None).await?;
    let interview =
        repo::real_interviews::create(&state.pool, auth_user.id(), &company, &fields).await?;
    Ok((StatusCode::CREATED, Json(interview)))
}

/// `GET /api/real-interviews/{id}`.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<RealInterview>> {
    Ok(Json(
        repo::real_interviews::get(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/real-interviews/{id}`.
pub async fn patch(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<RealInterviewPatch>,
) -> ApiResult<Json<RealInterview>> {
    let current = repo::real_interviews::get(&state.pool, auth_user.id(), id).await?;
    let fields = patch.apply(&current)?;
    let company = if fields.application_id != current.application_id {
        resolve_company(&state, auth_user.id(), &fields, Some(&current.company)).await?
    } else {
        fields.company.clone().unwrap_or(current.company)
    };
    Ok(Json(
        repo::real_interviews::update(&state.pool, auth_user.id(), id, &company, &fields).await?,
    ))
}

/// `DELETE /api/real-interviews/{id}` → `204`.
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::real_interviews::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}
