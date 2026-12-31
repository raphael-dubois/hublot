//! `POST /mcp` : la porte des agents (contrat, section 4.18). Le protocole est dans
//! [`crate::mcp`], ce que les agents peuvent faire dans [`hublot_core::agents::tools`].

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use hublot_core::agents::oauth::{SCOPE_OFFERS, SCOPE_PROFILE, SCOPE_SEARCHES, SCOPE_WORDS};
use hublot_core::agents::tools::{self, ToolError, Visitor};
use hublot_core::domain::JobSearchAccess;
use hublot_core::domain::agent::Agent;
use hublot_core::messages::agent as msg;
use hublot_core::{CoreError, CoreResult, agents, repo};
use serde_json::{Value, json};
use time::OffsetDateTime;

use crate::error::ApiError;
use crate::mcp::{self, Call, Fault, Message};
use crate::routes::agent_oauth::metadata_url;
use crate::routes::job_search;
use crate::state::AppState;

/// Une seule adresse. `GET` et `DELETE` répondent `405` : ils ouvraient et fermaient les
/// sessions des versions d'avant, dont Hublot se passe.
pub fn routes() -> Router<AppState> {
    Router::new().route("/mcp", post(receive))
}

async fn receive(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    let site = &state.config.frontend_url;
    // Une page web ne parle pas à la place d'un agent (attaque par DNS rebinding).
    if headers
        .get(header::ORIGIN)
        .is_some_and(|origin| origin.as_bytes() != site.as_bytes())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let agent = match find_agent(&state, &headers).await {
        Ok(Some(agent)) => agent,
        Ok(None) => return ask_for_access(site, &headers),
        Err(err) => return ApiError(err).into_response(),
    };
    let (id, modern, call) = match mcp::read(&body, &headers) {
        Ok(Message::Request { id, modern, call }) => (id, modern, call),
        Ok(Message::Notification) => return StatusCode::ACCEPTED.into_response(),
        Err((id, fault)) => return (fault.status, Json(fault.answer(id.as_ref()))).into_response(),
    };
    match respond(&state, &agent, call, modern).await {
        Ok(result) => Json(mcp::answer(&id, result, modern, site)).into_response(),
        Err(fault) => (fault.status, Json(fault.answer(Some(&id)))).into_response(),
    }
}

/// Clé d'accès ou jeton présenté par l'agent.
fn bearer(headers: &HeaderMap) -> Option<&str> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, secret) = value.split_once(' ')?;
    let secret = secret.trim();
    (scheme.eq_ignore_ascii_case("bearer") && !secret.is_empty()).then_some(secret)
}

async fn find_agent(state: &AppState, headers: &HeaderMap) -> CoreResult<Option<Agent>> {
    match bearer(headers) {
        Some(secret) => agents::authenticate(&state.pool, secret, OffsetDateTime::now_utc()).await,
        None => Ok(None),
    }
}

/// `401` : l'agent y lit où demander l'accès, et pour quoi.
fn ask_for_access(site: &str, headers: &HeaderMap) -> Response {
    let metadata = metadata_url(site);
    // Un accès refusé se distingue d'un accès jamais demandé : l'agent sait alors qu'il
    // doit le renouveler.
    let error = match bearer(headers) {
        Some(_) => "error=\"invalid_token\", ",
        None => "",
    };
    let challenge = format!(
        "Bearer {error}resource_metadata=\"{metadata}\", \
         scope=\"{SCOPE_OFFERS} {SCOPE_WORDS} {SCOPE_PROFILE} {SCOPE_SEARCHES}\""
    );
    let body = json!({
        "error": "invalid_token",
        "error_description": "A Hublot access token or access key is required"
    });
    let headers = [(header::WWW_AUTHENTICATE, challenge)];
    (StatusCode::UNAUTHORIZED, headers, Json(body)).into_response()
}

async fn respond(
    state: &AppState,
    agent: &Agent,
    call: Call,
    modern: bool,
) -> Result<Value, Fault> {
    let site = &state.config.frontend_url;
    Ok(match call {
        Call::Initialize { version } => mcp::initialized(&version, site, tools::INSTRUCTIONS),
        Call::Discover => mcp::discovered(tools::INSTRUCTIONS),
        Call::Ping => json!({}),
        Call::ListTools => mcp::tool_list(tools::list(agent), modern),
        Call::CallTool { name, arguments } => {
            match call_tool(state, agent, &name, arguments).await {
                Ok(value) => mcp::tool_answer(value),
                Err(ToolError::Unknown) => {
                    return Err(Fault::invalid_params(format!("Unknown tool: {name}")));
                }
                Err(ToolError::Refused(message)) => mcp::tool_failure(&message),
                Err(ToolError::Core(CoreError::RateLimited)) => {
                    mcp::tool_failure(CoreError::RateLimited.user_message())
                }
                Err(ToolError::Core(err)) => {
                    tracing::error!(error = %err, tool = name, "agent tool failed");
                    return Err(Fault::internal(msg::INTERNAL));
                }
            }
        }
    })
}

async fn call_tool(
    state: &AppState,
    agent: &Agent,
    name: &str,
    arguments: Value,
) -> Result<Value, ToolError> {
    // Un essai passe par la même file d'attente que les recherches des personnes. Le reste
    // a la sienne : lire toutes les offres d'un compte charge leurs textes.
    let gate = match tools::asks_the_service(name) {
        true => &state.job_search_gate,
        false => &state.agent_gate,
    };
    let _place = gate.enter().await?;
    let user = repo::users::find_by_id(&state.pool, agent.user_id)
        .await?
        .ok_or(CoreError::NotFound)?;
    let visitor = Visitor {
        pool: &state.pool,
        agent,
        offers: state.job_offers.as_ref(),
        tries: &state.agent_tries,
        site: &state.config.frontend_url,
        job_search_open: job_search::access(state, &user).await? == JobSearchAccess::Open,
        now: OffsetDateTime::now_utc(),
    };
    tools::call(&visitor, name, arguments).await
}
