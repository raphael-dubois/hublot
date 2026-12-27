//! Notifications (contrat, section 4.16).

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use hublot_core::domain::notification::{Notifications, ReadInput};
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody};
use crate::state::AppState;

/// Routes des notifications.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/notifications", get(list))
        .route("/api/notifications/read", post(read))
}

/// `GET /api/notifications` : les dernières, et combien ne sont pas lues.
///
/// Hublot les demande à l'ouverture, puis tant qu'il reste ouvert : c'est le signe que
/// la personne est là, et que ses alertes servent à quelqu'un.
async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Notifications>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    repo::users::note_visit(pool, user_id).await?;
    Ok(Json(Notifications {
        items: repo::notifications::list_recent(pool, user_id).await?,
        unread: repo::notifications::count_unread(pool, user_id).await?,
    }))
}

/// `POST /api/notifications/read` → `204` : celles-ci sont lues, ou toutes.
async fn read(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<ReadInput>,
) -> ApiResult<StatusCode> {
    repo::notifications::mark_read(&state.pool, auth_user.id(), input.ids.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}
