//! Messages prêts à envoyer (contrat, section 4.5) : lettre de motivation,
//! relance et remerciement.

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, patch};
use axum::{Json, Router};
use hublot_core::ai::message_writing;
use hublot_core::domain::application_message::{
    ApplicationMessage, MessagePatch, MessageQuery, NewMessage,
};
use hublot_core::domain::{Page, Pagination};
use hublot_core::{CoreError, repo};

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// Routes des messages.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/applications/{id}/messages", get(list).post(write))
        .route("/api/messages/{id}", patch(update).delete(remove))
}

/// `GET /api/applications/{id}/messages`, du plus récent au plus ancien.
async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(application_id): ResourceId,
    QueryParams(query): QueryParams<MessageQuery>,
) -> ApiResult<Json<Page<ApplicationMessage>>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    if !repo::applications::exists(pool, user_id, application_id).await? {
        return Err(ApiError(CoreError::NotFound));
    }
    let page = Pagination::new(query.limit, query.offset);
    Ok(Json(
        repo::application_messages::list(pool, user_id, application_id, page).await?,
    ))
}

/// `POST /api/applications/{id}/messages` 🤖 → `201`. Les messages précédents
/// restent.
async fn write(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(application_id): ResourceId,
    JsonBody(input): JsonBody<NewMessage>,
) -> ApiResult<(StatusCode, Json<ApplicationMessage>)> {
    let message = message_writing::write_message(
        &state.pool,
        &state.ai,
        &auth_user.user,
        application_id,
        input,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(message)))
}

/// `PATCH /api/messages/{id}` : les corrections de la personne.
async fn update(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(input): JsonBody<MessagePatch>,
) -> ApiResult<Json<ApplicationMessage>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    let current = repo::application_messages::get(pool, user_id, id).await?;
    let text = input.apply(&current)?;
    Ok(Json(
        repo::application_messages::update(pool, user_id, id, &text).await?,
    ))
}

/// `DELETE /api/messages/{id}` → `204`.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::application_messages::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}
