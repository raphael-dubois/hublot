//! Routes système publiques : `GET /api/health` et `GET /api/config`.

use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use hublot_core::{interview, repo};
use serde::Serialize;

use crate::state::AppState;

/// Délai maximal accordé à la base pour répondre au `SELECT 1` du health check.
const HEALTH_DB_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Serialize)]
struct HealthBody {
    status: &'static str,
    database: &'static str,
}

/// `GET /api/health` : `200` si la base répond, `503` sinon.
pub async fn health(State(state): State<AppState>) -> Response {
    let database_ok = matches!(
        tokio::time::timeout(HEALTH_DB_TIMEOUT, repo::ping(&state.pool)).await,
        Ok(Ok(()))
    );
    if database_ok {
        let body = HealthBody {
            status: "ok",
            database: "ok",
        };
        (StatusCode::OK, Json(body)).into_response()
    } else {
        tracing::warn!("health check: database is not responding");
        let body = HealthBody {
            status: "degraded",
            database: "down",
        };
        (StatusCode::SERVICE_UNAVAILABLE, Json(body)).into_response()
    }
}

/// Réponse de `GET /api/config` (forme exacte du contrat).
#[derive(Serialize)]
pub struct PublicConfig {
    app_name: &'static str,
    version: &'static str,
    linkedin_enabled: bool,
    ai: AiConfig,
    interview: InterviewConfig,
}

#[derive(Serialize)]
struct AiConfig {
    hublot_key_available: bool,
    mock_mode: bool,
    daily_quota: i32,
}

#[derive(Serialize)]
struct InterviewConfig {
    max_answer_seconds: u32,
    max_audio_bytes: usize,
    min_questions: i32,
    max_questions: i32,
}

/// `GET /api/config` : informations publiques utiles au frontend.
pub async fn config(State(state): State<AppState>) -> Json<PublicConfig> {
    let config = &state.config;
    Json(PublicConfig {
        app_name: "Hublot",
        version: env!("CARGO_PKG_VERSION"),
        linkedin_enabled: config.linkedin.is_some(),
        ai: AiConfig {
            hublot_key_available: !config.ai_mock_mode(),
            mock_mode: config.ai_mock_mode(),
            daily_quota: config.ai_daily_quota,
        },
        interview: InterviewConfig {
            max_answer_seconds: interview::MAX_ANSWER_SECONDS,
            max_audio_bytes: interview::MAX_AUDIO_BYTES,
            min_questions: interview::MIN_QUESTIONS,
            max_questions: interview::MAX_QUESTIONS,
        },
    })
}
