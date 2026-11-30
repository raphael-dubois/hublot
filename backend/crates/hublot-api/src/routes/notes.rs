//! CRUD du journal de bord (contrat, section 4.6).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use hublot_core::ai::tasks;
use hublot_core::domain::Page;
use hublot_core::domain::note::{NewNote, Note, NotePatch, NoteQuery};
use hublot_core::domain::story::CareerStory;
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, repo};
use serde::Serialize;
use uuid::Uuid;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// Vérifie qu'une candidature liée appartient bien à l'utilisateur.
/// Sinon `422` sur le champ `application_id` (sans révéler qu'elle existe).
pub async fn ensure_application_owned(
    state: &AppState,
    user_id: Uuid,
    application_id: Option<Uuid>,
) -> ApiResult<()> {
    if let Some(application_id) = application_id
        && !repo::applications::exists(&state.pool, user_id, application_id).await?
    {
        return Err(CoreError::field("application_id", msg::APPLICATION_NOT_FOUND).into());
    }
    Ok(())
}

/// `GET /api/notes?kind=&application_id=&q=`, triées par `updated_at` décroissant.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<NoteQuery>,
) -> ApiResult<Json<Page<Note>>> {
    Ok(Json(
        repo::notes::list(&state.pool, auth_user.id(), &query).await?,
    ))
}

/// `POST /api/notes` → `201`.
pub async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewNote>,
) -> ApiResult<(StatusCode, Json<Note>)> {
    let fields = input.validate()?;
    ensure_application_owned(&state, auth_user.id(), fields.application_id).await?;
    let note = repo::notes::create(&state.pool, auth_user.id(), &fields).await?;
    Ok((StatusCode::CREATED, Json(note)))
}

/// `GET /api/notes/{id}`.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<Note>> {
    Ok(Json(
        repo::notes::get(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/notes/{id}` : mise à jour partielle.
pub async fn patch(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<NotePatch>,
) -> ApiResult<Json<Note>> {
    let current = repo::notes::get(&state.pool, auth_user.id(), id).await?;
    let fields = patch.apply(&current)?;
    if fields.application_id != current.application_id {
        ensure_application_owned(&state, auth_user.id(), fields.application_id).await?;
    }
    Ok(Json(
        repo::notes::update(&state.pool, auth_user.id(), id, &fields).await?,
    ))
}

/// `DELETE /api/notes/{id}` → `204`.
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::notes::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Réponse de l'extraction : `{ "items": CareerStory[] }` (sans `total`).
#[derive(Debug, Serialize)]
pub struct ExtractedStories {
    pub items: Vec<CareerStory>,
}

/// `POST /api/notes/{id}/extract-stories` 🤖 → `201` avec 0 à 3 histoires
/// STAR. `403 NOTE_PRIVATE` si la note est privée (sans consommer de quota).
pub async fn extract_stories(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<(StatusCode, Json<ExtractedStories>)> {
    let items = tasks::extract_note_stories(&state.pool, &state.ai, &auth_user.user, id).await?;
    Ok((StatusCode::CREATED, Json(ExtractedStories { items })))
}
