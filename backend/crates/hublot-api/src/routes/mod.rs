//! Table de routage de l'API : chaque route du contrat est déclarée ici,
//! puis traitée par un handler du sous-module correspondant.

pub mod account;
pub mod agent_oauth;
pub mod agents;
pub mod ai_settings;
pub mod alert_settings;
pub mod application_messages;
pub mod applications;
pub mod assistant;
pub mod auth;
pub mod certifications;
pub mod dashboard;
pub mod job_search;
pub mod linkedin;
pub mod mcp;
pub mod mock_interviews;
pub mod notes;
pub mod notifications;
pub mod offer_comparison;
pub mod offer_reading;
pub mod profile;
pub mod profile_import;
pub mod real_interviews;
pub mod saved_filters;
pub mod skills;
pub mod stats;
pub mod stories;
pub mod system;
pub mod towns;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::{HeaderValue, Method, Request, StatusCode, header};
use axum::middleware;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use hublot_core::CoreError;
use tower_http::cors::CorsLayer;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::Level;

use crate::error::ApiError;
use crate::state::AppState;

/// Limite de taille du corps de requête pour toutes les routes (1 Mo)…
pub const DEFAULT_BODY_LIMIT: usize = 1024 * 1024;
/// …sauf l'envoi d'une réponse audio (`POST /answer`), limité à 12 Mo…
pub const UPLOAD_BODY_LIMIT: usize = 12 * 1024 * 1024;
/// …et celui d'un CV, limité à 6 Mo : 5 Mo de PDF et l'enveloppe du formulaire.
pub const CV_BODY_LIMIT: usize = 6 * 1024 * 1024;

/// Construit le routeur complet de l'API, prêt à être servi.
pub fn router(state: AppState) -> Router {
    let routes = Router::new()
        // Système (public)
        .route("/api/health", get(system::health))
        .route("/api/config", get(system::config))
        // Authentification
        .route("/api/auth/register", post(auth::register))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/password", post(account::change_password))
        // Connexion LinkedIn (OpenID Connect)
        .route("/api/auth/linkedin/start", get(linkedin::start))
        .route("/api/auth/linkedin/callback", get(linkedin::callback))
        .route("/api/auth/linkedin", delete(linkedin::unlink))
        // Profil, compte et onboarding
        .route(
            "/api/profile",
            get(profile::get_profile).put(profile::put_profile),
        )
        .route(
            "/api/account",
            patch(profile::patch_account).delete(account::delete_account),
        )
        .route("/api/account/export", get(account::export))
        .route(
            "/api/onboarding/complete",
            post(profile::complete_onboarding),
        )
        // Réglages IA
        .route(
            "/api/ai/settings",
            get(ai_settings::get_settings)
                .put(ai_settings::put_settings)
                .patch(ai_settings::patch_settings),
        )
        .route("/api/ai/settings/key", delete(ai_settings::delete_key))
        // Candidatures
        .route(
            "/api/applications",
            get(applications::list).post(applications::create),
        )
        .route("/api/applications/facets", get(applications::facets))
        .route(
            "/api/applications/{id}",
            get(applications::get)
                .patch(applications::patch)
                .delete(applications::delete),
        )
        .route(
            "/api/applications/{id}/analyze",
            post(applications::analyze),
        )
        // Journal de bord
        .route("/api/notes", get(notes::list).post(notes::create))
        .route(
            "/api/notes/{id}",
            get(notes::get).patch(notes::patch).delete(notes::delete),
        )
        .route(
            "/api/notes/{id}/extract-stories",
            post(notes::extract_stories),
        )
        // Mémoire de carrière
        .route("/api/stories", get(stories::list).post(stories::create))
        .route(
            "/api/stories/{id}",
            get(stories::get)
                .patch(stories::patch)
                .delete(stories::delete),
        )
        // Entretiens réels
        .route(
            "/api/real-interviews",
            get(real_interviews::list).post(real_interviews::create),
        )
        .route(
            "/api/real-interviews/{id}",
            get(real_interviews::get)
                .patch(real_interviews::patch)
                .delete(real_interviews::delete),
        )
        // Simulations d'entretien (hors envoi de réponse, voir plus bas)
        .route(
            "/api/mock-interviews",
            get(mock_interviews::list).post(mock_interviews::create),
        )
        .route(
            "/api/mock-interviews/{id}",
            get(mock_interviews::get).delete(mock_interviews::delete),
        )
        .route(
            "/api/mock-interviews/{id}/finish",
            post(mock_interviews::finish),
        )
        // Hublot AI, l'assistant de la colonne de droite
        .route("/api/assistant/conversations", get(assistant::list))
        .route(
            "/api/assistant/conversations/{id}",
            get(assistant::get).delete(assistant::delete),
        )
        .route("/api/assistant/messages", post(assistant::send))
        // Tableau de bord et progression
        .route("/api/dashboard", get(dashboard::dashboard))
        .route("/api/priorities", get(dashboard::priorities))
        .route("/api/stats/progress", get(stats::progress))
        .route("/api/stats/search", get(stats::search))
        // Fonctions du sprint P9 : chacune déclare ses routes dans son module.
        .merge(offer_reading::routes())
        .merge(offer_comparison::routes())
        .merge(skills::routes())
        .merge(certifications::routes())
        .merge(saved_filters::routes())
        .merge(application_messages::routes())
        // Offres d'emploi (sprint P10), et ce que Hublot en annonce (sprint P11)
        .merge(job_search::routes())
        .merge(towns::routes())
        .merge(notifications::routes())
        .merge(alert_settings::routes())
        // Agents de la personne : ses réglages, l'accord (OAuth) et le serveur MCP
        .merge(agents::routes())
        .merge(agent_oauth::routes())
        .merge(mcp::routes())
        .layer(DefaultBodyLimit::max(DEFAULT_BODY_LIMIT))
        .layer(RequestBodyLimitLayer::new(DEFAULT_BODY_LIMIT));

    // L'envoi d'une réponse audio a sa propre limite de taille (12 Mo).
    let uploads = Router::new()
        .route(
            "/api/mock-interviews/{id}/answer",
            post(mock_interviews::answer),
        )
        .layer(DefaultBodyLimit::max(UPLOAD_BODY_LIMIT))
        .layer(RequestBodyLimitLayer::new(UPLOAD_BODY_LIMIT));

    // L'import d'un CV aussi (6 Mo).
    let cv_import = profile_import::routes()
        .layer(DefaultBodyLimit::max(CV_BODY_LIMIT))
        .layer(RequestBodyLimitLayer::new(CV_BODY_LIMIT));

    let cors = cors_layer(&state.config.frontend_url);

    Router::new()
        .merge(routes)
        .merge(uploads)
        .merge(cv_import)
        .fallback(fallback)
        .layer(middleware::map_response(normalize_payload_too_large))
        .layer(
            TraceLayer::new_for_http()
                // Seul le chemin est journalisé : la query string peut contenir
                // des secrets (code OAuth LinkedIn par exemple).
                .make_span_with(|request: &Request<_>| {
                    tracing::info_span!(
                        "http",
                        method = %request.method(),
                        path = %request.uri().path(),
                    )
                })
                .on_response(DefaultOnResponse::new().level(Level::INFO)),
        )
        .layer(cors)
        .with_state(state)
}

/// CORS : autorise uniquement le frontend, avec les cookies (utile hors proxy Vite).
fn cors_layer(frontend_url: &str) -> CorsLayer {
    let base = CorsLayer::new()
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT])
        .allow_credentials(true);
    match HeaderValue::from_str(frontend_url) {
        Ok(origin) => base.allow_origin(origin),
        Err(_) => {
            tracing::warn!("FRONTEND_URL is not a valid origin, CORS stays closed");
            base
        }
    }
}

/// Route inconnue : `404 NOT_FOUND` au format d'erreur du contrat.
async fn fallback() -> ApiError {
    ApiError(CoreError::NotFound)
}

/// Le middleware de limite de taille répond `413` avec un corps texte :
/// on le remplace par le format d'erreur unique du contrat.
async fn normalize_payload_too_large(response: Response) -> Response {
    let is_json = response
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|value| value.as_bytes().starts_with(b"application/json"));
    if response.status() == StatusCode::PAYLOAD_TOO_LARGE && !is_json {
        return ApiError(CoreError::PayloadTooLarge).into_response();
    }
    response
}
