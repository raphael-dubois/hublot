//! Agents reliés à un compte, vus par la personne (contrat, section 4.18) : qui entre,
//! avec quels droits, et ce qu'il lui a laissé. L'agent, lui, passe par
//! [`super::agent_oauth`] pour entrer, puis par [`super::mcp`].

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use hublot_core::agents::{self, oauth};
use hublot_core::domain::agent::{AgentCard, AgentInput, AgentWord};
use hublot_core::domain::job_search::JobSearchDetail;
use hublot_core::domain::search_proposal::SearchProposal;
use hublot_core::{job_search, repo};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, ResourceId};
use crate::routes::job_search::ensure_open;
use crate::state::AppState;

/// Routes des agents.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/agents", get(list).post(create))
        .route("/api/agents/{id}", patch(update).delete(remove))
        .route("/api/agents/{id}/revoke", post(revoke))
        .route("/api/agents/requests/read", post(read_request))
        .route("/api/agents/requests/accept", post(accept_request))
        .route("/api/agents/requests/refuse", post(refuse_request))
        .route("/api/agents/words", get(words))
        .route("/api/agents/words/{id}/seen", post(word_seen))
        .route("/api/agents/proposals", get(proposals))
        .route("/api/agents/proposals/{id}/accept", post(accept_proposal))
        .route("/api/agents/proposals/{id}/refuse", post(refuse_proposal))
}

/// Réponse de `GET /api/agents`.
#[derive(Serialize)]
struct Agents {
    items: Vec<AgentCard>,
    total: usize,
    /// Adresse à donner à un agent.
    server_url: String,
}

/// `GET /api/agents` : les agents reliés ou coupés, et leurs visites.
async fn list(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<Json<Agents>> {
    let items = agents::cards(&state.pool, auth_user.id()).await?;
    Ok(Json(Agents {
        total: items.len(),
        items,
        server_url: oauth::resource(&state.config.frontend_url),
    }))
}

/// Réponse de `POST /api/agents`.
#[derive(Serialize)]
struct NewKey {
    agent: AgentCard,
    /// La clé d'accès : elle ne se relira plus.
    key: String,
}

/// `POST /api/agents` → `201` : un agent qui entre avec une clé.
async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<AgentInput>,
) -> ApiResult<(StatusCode, Json<NewKey>)> {
    let settings = input.create(None)?;
    let now = OffsetDateTime::now_utc();
    let (agent, key) = agents::create_with_key(&state.pool, auth_user.id(), &settings, now).await?;
    let agent = agents::card(&state.pool, agent).await?;
    Ok((StatusCode::CREATED, Json(NewKey { agent, key })))
}

/// `PATCH /api/agents/{id}` : son nom, ses droits.
async fn update(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(input): JsonBody<AgentInput>,
) -> ApiResult<Json<AgentCard>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    let settings = input.change(&repo::agents::get(pool, user_id, id).await?)?;
    let agent = repo::agents::update(pool, user_id, id, &settings).await?;
    Ok(Json(agents::card(pool, agent).await?))
}

/// `POST /api/agents/{id}/revoke` : coupe l'accès. Les mots restent.
async fn revoke(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<AgentCard>> {
    let now = OffsetDateTime::now_utc();
    let agent = repo::agents::revoke(&state.pool, auth_user.id(), id, now).await?;
    Ok(Json(agents::card(&state.pool, agent).await?))
}

/// `DELETE /api/agents/{id}` → `204` : l'agent, ses visites et ses mots disparaissent.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::agents::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Demande d'accès reçue par la page d'accord, telle quelle.
#[derive(Deserialize)]
struct Asked {
    #[serde(default)]
    request: String,
}

/// Ce que montre la page d'accord.
#[derive(Serialize)]
struct RequestView {
    /// Nom que l'agent se donne : à lui seul, il ne prouve rien.
    name: String,
    /// Où part la réponse : c'est ce qui dit à qui on a affaire.
    host: String,
    /// Droits demandés.
    can_write: bool,
    can_read_profile: bool,
    /// L'agent, si la personne l'a déjà accepté une fois.
    known: Option<AgentCard>,
}

/// `POST /api/agents/requests/read` : qui demande quoi.
async fn read_request(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(asked): JsonBody<Asked>,
) -> ApiResult<Json<RequestView>> {
    let now = OffsetDateTime::now_utc();
    let request = oauth::read_request(&state.secrets, &asked.request, now)?;
    let pool = &state.pool;
    let known = match repo::agents::find_by_client(pool, auth_user.id(), &request.client_id).await?
    {
        Some(agent) => Some(agents::card(pool, agent).await?),
        None => None,
    };
    Ok(Json(RequestView {
        host: request.host(),
        name: request.client_name,
        can_write: request.wants_words,
        can_read_profile: request.wants_profile,
        known,
    }))
}

/// Accord de la personne : la demande, et ce qu'elle a choisi.
#[derive(Deserialize)]
struct Accepted {
    #[serde(default)]
    request: String,
    #[serde(flatten)]
    settings: AgentInput,
}

/// Où le navigateur retourne après la réponse.
#[derive(Serialize)]
struct GoBack {
    redirect_to: String,
}

/// `POST /api/agents/requests/accept` : la personne laisse entrer l'agent.
async fn accept_request(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(accepted): JsonBody<Accepted>,
) -> ApiResult<Json<GoBack>> {
    let now = OffsetDateTime::now_utc();
    let request = oauth::read_request(&state.secrets, &accepted.request, now)?;
    let settings = accepted.settings.create(Some(&request.client_name))?;
    let redirect_to = oauth::accept(
        &state.pool,
        &state.config.frontend_url,
        auth_user.id(),
        &request,
        &settings,
        now,
    )
    .await?;
    Ok(Json(GoBack { redirect_to }))
}

/// `POST /api/agents/requests/refuse` : rien n'est enregistré.
async fn refuse_request(
    State(state): State<AppState>,
    _auth_user: AuthUser,
    JsonBody(asked): JsonBody<Asked>,
) -> ApiResult<Json<GoBack>> {
    let request = oauth::read_request(&state.secrets, &asked.request, OffsetDateTime::now_utc())?;
    let redirect_to = oauth::refuse(&state.config.frontend_url, &request)?;
    Ok(Json(GoBack { redirect_to }))
}

/// Réponse de `GET /api/agents/words`.
#[derive(Serialize)]
struct Words {
    items: Vec<AgentWord>,
    total: usize,
}

/// `GET /api/agents/words` : ce que les agents ont laissé, le plus récent d'abord. Les
/// mots des offres écartées n'y sont plus.
async fn words(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<Json<Words>> {
    let items = repo::agents::words(&state.pool, auth_user.id(), false).await?;
    Ok(Json(Words {
        total: items.len(),
        items,
    }))
}

/// `POST /api/agents/words/{id}/seen` → `204` : la personne a lu ce mot.
async fn word_seen(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    let now = OffsetDateTime::now_utc();
    repo::agents::mark_word_seen(&state.pool, auth_user.id(), id, now).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Réponse de `GET /api/agents/proposals`.
#[derive(Serialize)]
struct Proposals {
    items: Vec<SearchProposal>,
    total: usize,
}

/// `GET /api/agents/proposals` : les recherches que les agents proposent, et celles que la
/// personne a acceptées, la plus récente d'abord.
async fn proposals(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Proposals>> {
    let items = agents::proposals(&state.pool, auth_user.id()).await?;
    Ok(Json(Proposals {
        total: items.len(),
        items,
    }))
}

/// Réponse de `POST /api/agents/proposals/{id}/accept`.
#[derive(Serialize)]
struct Accomplished {
    search: JobSearchDetail,
    /// Faux si le service d'offres n'a pas répondu : la recherche est enregistrée quand
    /// même, et Hublot la relancera.
    searched: bool,
}

/// `POST /api/agents/proposals/{id}/accept` : enregistre la recherche, puis la lance.
async fn accept_proposal(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<Accomplished>> {
    ensure_open(&state, &auth_user.user).await?;
    let (pool, user_id) = (&state.pool, auth_user.id());
    let place = state.job_search_gate.enter().await?;
    let source = state.job_offers.as_ref();
    let now = OffsetDateTime::now_utc();
    let (search_id, searched) = agents::accept_proposal(pool, source, user_id, id, now).await?;
    drop(place);
    Ok(Json(Accomplished {
        search: job_search::detail(pool, user_id, search_id).await?,
        searched,
    }))
}

/// `POST /api/agents/proposals/{id}/refuse` → `204` : rien ne change.
async fn refuse_proposal(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    let now = OffsetDateTime::now_utc();
    repo::search_proposals::refuse(&state.pool, auth_user.id(), id, now).await?;
    Ok(StatusCode::NO_CONTENT)
}
