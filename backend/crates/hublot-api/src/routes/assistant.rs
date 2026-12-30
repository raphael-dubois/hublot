//! Hublot AI, l'assistant de la colonne de droite : historique des
//! conversations et réponses en flux.

use std::convert::Infallible;

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use hublot_core::ai::assistant;
use hublot_core::domain::Page;
use hublot_core::domain::assistant::{
    AssistantConversation, AssistantConversationDetail, AssistantMessageInput,
};
use hublot_core::{CoreError, repo};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// Paramètres de `GET /api/assistant/conversations`.
#[derive(Debug, Default, Deserialize)]
pub struct ConversationQuery {
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

/// `GET /api/assistant/conversations` : historique, les plus récentes d'abord.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<ConversationQuery>,
) -> ApiResult<Json<Page<AssistantConversation>>> {
    Ok(Json(
        repo::assistant::list(&state.pool, auth_user.id(), query.limit, query.offset).await?,
    ))
}

/// `GET /api/assistant/conversations/{id}` : la conversation et ses messages.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<AssistantConversationDetail>> {
    Ok(Json(
        repo::assistant::detail(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `DELETE /api/assistant/conversations/{id}` → `204`.
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::assistant::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/assistant/messages` → `200 text/event-stream`.
///
/// Les erreurs connues avant la réponse (validation, conversation
/// introuvable, pas de clé Gemini) gardent le format JSON habituel. Ensuite,
/// le flux envoie dans l'ordre :
/// - `start` : `{ conversation, message }` (la question enregistrée) ;
/// - `delta` : `{ text }`, un morceau de réponse, autant de fois que nécessaire ;
/// - `done` : `{ message }`, la réponse enregistrée ; ou bien `error` :
///   `{ error: { code, message } }`, et la question est alors retirée.
///
/// Si l'écran se ferme en cours de route, la réponse est tout de même
/// enregistrée dans l'historique.
pub async fn send(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<AssistantMessageInput>,
) -> ApiResult<Response> {
    let ask = input.validate()?;
    let turn = assistant::prepare(&state.pool, &state.ai, &auth_user.user, ask).await?;

    let (events, receiver) = mpsc::unbounded_channel::<Result<Event, Infallible>>();
    let _ = events.send(Ok(event(
        "start",
        &json!({ "conversation": turn.conversation, "message": turn.user_message }),
    )));

    let pool = state.pool.clone();
    tokio::spawn(async move {
        let (deltas, mut pieces) = mpsc::unbounded_channel::<String>();
        let forward_to = events.clone();
        let forward = tokio::spawn(async move {
            while let Some(text) = pieces.recv().await {
                let _ = forward_to.send(Ok(event("delta", &json!({ "text": text }))));
            }
        });
        let result = assistant::answer(&pool, turn, &deltas).await;
        drop(deltas);
        // Tous les morceaux partent avant l'événement final.
        let _ = forward.await;
        let last = match result {
            Ok(message) => event("done", &json!({ "message": message })),
            Err(err) => error_event(&err),
        };
        let _ = events.send(Ok(last));
    });

    let mut response = Sse::new(UnboundedReceiverStream::new(receiver))
        .keep_alive(KeepAlive::default())
        .into_response();
    // nginx ne doit pas retenir le flux : chaque morceau part aussitôt.
    response.headers_mut().insert(
        HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );
    Ok(response)
}

/// Événement SSE nommé, avec un objet JSON en données.
fn event(name: &'static str, data: &serde_json::Value) -> Event {
    Event::default().event(name).data(data.to_string())
}

/// Erreur survenue pendant le flux, au format d'erreur habituel de l'API.
fn error_event(err: &CoreError) -> Event {
    match err {
        CoreError::Database(_) | CoreError::Internal(_) => {
            tracing::error!(error = %err, "assistant answer failed with an internal error");
        }
        _ => tracing::warn!(error = %err, "assistant answer failed"),
    }
    event(
        "error",
        &json!({ "error": { "code": err.code(), "message": err.user_message() } }),
    )
}
