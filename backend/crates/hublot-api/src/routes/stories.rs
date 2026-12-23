//! Mémoire de carrière : CRUD des histoires STAR (contrat, section 4.7).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use hublot_core::domain::Page;
use hublot_core::domain::story::{CareerStory, NewStory, StoryPatch, StoryQuery};
use hublot_core::messages::field as msg;
use hublot_core::repo::storage::AccountWrite;
use hublot_core::{CoreError, repo};
use uuid::Uuid;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// Une histoire ne peut citer comme source qu'une note du même utilisateur.
async fn ensure_note_owned(
    state: &AppState,
    user_id: Uuid,
    note_id: Option<Uuid>,
) -> ApiResult<()> {
    if let Some(note_id) = note_id
        && repo::notes::get(&state.pool, user_id, note_id)
            .await
            .is_err()
    {
        return Err(CoreError::field("source_note_id", msg::INVALID_VALUE).into());
    }
    Ok(())
}

/// `GET /api/stories?q=`.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<StoryQuery>,
) -> ApiResult<Json<Page<CareerStory>>> {
    Ok(Json(
        repo::stories::list(&state.pool, auth_user.id(), &query).await?,
    ))
}

/// `POST /api/stories` → `201`.
pub async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewStory>,
) -> ApiResult<(StatusCode, Json<CareerStory>)> {
    let fields = input.validate()?;
    ensure_note_owned(&state, auth_user.id(), fields.source_note_id).await?;
    let mut write = AccountWrite::begin(&state.pool, auth_user.id()).await?;
    let story = repo::stories::create(&mut *write.tx, auth_user.id(), &fields).await?;
    write.commit().await?;
    Ok((StatusCode::CREATED, Json(story)))
}

/// `GET /api/stories/{id}`.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<CareerStory>> {
    Ok(Json(
        repo::stories::get(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/stories/{id}`.
pub async fn patch(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<StoryPatch>,
) -> ApiResult<Json<CareerStory>> {
    let current = repo::stories::get(&state.pool, auth_user.id(), id).await?;
    let fields = patch.apply(&current)?;
    if fields.source_note_id != current.source_note_id {
        ensure_note_owned(&state, auth_user.id(), fields.source_note_id).await?;
    }
    Ok(Json(
        repo::stories::update(&state.pool, auth_user.id(), id, &fields).await?,
    ))
}

/// `DELETE /api/stories/{id}` → `204`.
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::stories::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}
