//! Comment un agent demande l'accès, et ce qu'il doit savoir pour le faire (contrat,
//! section 4.18). Ces routes suivent OAuth 2.1 et MCP, pas le format du contrat : leurs
//! réponses et leurs erreurs sont celles que les agents attendent.
//!
//! La demande arrive par le navigateur de la personne, qui passe ensuite par la page
//! d'accord de Hublot. Les échanges de jetons viennent des serveurs de l'agent.

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use hublot_core::agents::oauth::{
    self, AuthorizeQuery, ClientMetadata, OAuthError, Rejection, SCOPE_OFFERS, SCOPE_PROFILE,
    SCOPE_SEARCHES, SCOPE_WORDS, TokenForm,
};
use serde_json::{Value, json};
use time::OffsetDateTime;

use crate::error::ApiError;
use crate::extract::QueryParams;
use crate::state::AppState;

/// Page d'accord de Hublot, où la personne répond à la demande.
const CONSENT_PAGE: &str = "/app/agents/accept";

/// Routes d'OAuth, hors de `/api` : leurs adresses sont fixées par les normes.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/.well-known/oauth-protected-resource",
            get(protected_resource),
        )
        .route(
            "/.well-known/oauth-protected-resource/mcp",
            get(protected_resource),
        )
        .route(
            "/.well-known/oauth-authorization-server",
            get(authorization_server),
        )
        .route("/oauth/authorize", get(authorize))
        .route("/oauth/token", post(token))
        .route("/oauth/register", post(register))
}

/// Adresse où un agent sans accès apprend comment en demander un.
pub fn metadata_url(site: &str) -> String {
    format!("{site}/.well-known/oauth-protected-resource/mcp")
}

/// Le serveur MCP, et qui en donne l'accès (RFC 9728).
async fn protected_resource(State(state): State<AppState>) -> Json<Value> {
    let site = &state.config.frontend_url;
    Json(json!({
        "resource": oauth::resource(site),
        "resource_name": "Hublot",
        "authorization_servers": [site],
        "scopes_supported": [SCOPE_OFFERS, SCOPE_WORDS, SCOPE_PROFILE, SCOPE_SEARCHES],
        "bearer_methods_supported": ["header"]
    }))
}

/// Comment demander l'accès (RFC 8414).
async fn authorization_server(State(state): State<AppState>) -> Json<Value> {
    let site = &state.config.frontend_url;
    Json(json!({
        "issuer": site,
        "authorization_endpoint": format!("{site}/oauth/authorize"),
        "token_endpoint": format!("{site}/oauth/token"),
        "registration_endpoint": format!("{site}/oauth/register"),
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "client_id_metadata_document_supported": true,
        "authorization_response_iss_parameter_supported": true,
        "scopes_supported": [SCOPE_OFFERS, SCOPE_WORDS, SCOPE_PROFILE, SCOPE_SEARCHES, "offline_access"]
    }))
}

/// `GET /oauth/authorize` → `303` vers la page d'accord, avec la demande signée.
async fn authorize(
    State(state): State<AppState>,
    query: Result<QueryParams<AuthorizeQuery>, ApiError>,
) -> Response {
    let Ok(QueryParams(query)) = query else {
        return unusable_request("invalid_request: wrong parameters");
    };
    let site = &state.config.frontend_url;
    // Lire la fiche d'un agent sort du serveur : peu de demandes à la fois.
    let _place = match state.agent_identity_gate.enter().await {
        Ok(place) => place,
        Err(err) => return ApiError(err).into_response(),
    };
    let now = OffsetDateTime::now_utc();
    let directory = state.agent_directory.as_ref();
    match oauth::request_access(&state.secrets, directory, site, query, now).await {
        // Le texte signé n'a que des caractères permis dans une adresse.
        Ok(request) => {
            Redirect::to(&format!("{site}{CONSENT_PAGE}?request={request}")).into_response()
        }
        Err(Rejection::Back(address)) => Redirect::to(&address).into_response(),
        Err(Rejection::Here(OAuthError::Core(err))) => ApiError(err).into_response(),
        Err(Rejection::Here(refused)) => unusable_request(&refused.to_string()),
    }
}

/// Demande que Hublot ne peut ni montrer, ni renvoyer à l'agent. Une phrase pour la
/// personne, qui la lit dans son navigateur, et la raison pour qui programme l'agent.
fn unusable_request(reason: &str) -> Response {
    let text = format!(
        "Hublot ne reconnaît pas cette demande d'accès. Retournez dans votre agent, puis \
         recommencez.\n\n{reason}\n"
    );
    (StatusCode::BAD_REQUEST, text).into_response()
}

/// `POST /oauth/token` : un code ou un renouvellement, contre une heure d'accès.
async fn token(State(state): State<AppState>, body: Bytes) -> Response {
    let Ok(form) = serde_urlencoded::from_bytes::<TokenForm>(&body) else {
        return refusal("invalid_request", "expected a URL-encoded form");
    };
    let (site, now) = (&state.config.frontend_url, OffsetDateTime::now_utc());
    match oauth::exchange(&state.pool, site, form, now).await {
        Ok(tokens) => never_stored(Json(tokens).into_response()),
        Err(err) => explain(err),
    }
}

/// `POST /oauth/register` → `201` : un agent qui ne publie pas de fiche (RFC 7591).
async fn register(State(state): State<AppState>, body: Bytes) -> Response {
    let Ok(metadata) = serde_json::from_slice::<ClientMetadata>(&body) else {
        return refusal("invalid_client_metadata", "expected a JSON document");
    };
    match oauth::register(&state.secrets, metadata) {
        Ok((client_id, client)) => {
            let answer = json!({
                "client_id": client_id,
                "client_id_issued_at": OffsetDateTime::now_utc().unix_timestamp(),
                "client_name": client.name,
                "redirect_uris": client.redirect_uris,
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "token_endpoint_auth_method": "none"
            });
            never_stored((StatusCode::CREATED, Json(answer)).into_response())
        }
        Err(err) => explain(err),
    }
}

/// Erreur au format d'OAuth.
fn explain(err: OAuthError) -> Response {
    match err {
        OAuthError::Refused { code, reason } => refusal(code, reason),
        OAuthError::Core(err) => ApiError(err).into_response(),
    }
}

fn refusal(code: &str, reason: &str) -> Response {
    let answer = json!({ "error": code, "error_description": reason });
    never_stored((StatusCode::BAD_REQUEST, Json(answer)).into_response())
}

/// Un jeton ne reste dans aucun cache.
fn never_stored(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
