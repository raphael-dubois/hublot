//! Conversion des erreurs métier en réponses HTTP au format du contrat :
//!
//! ```json
//! { "error": { "code": "...", "message": "...", "details": null } }
//! ```
//!
//! C'est le **seul** endroit qui associe un code d'erreur à un statut HTTP.

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use hublot_core::{CoreError, FieldErrors};
use serde::Serialize;

/// Erreur renvoyée par les handlers : enveloppe une [`CoreError`].
#[derive(Debug)]
pub struct ApiError(pub CoreError);

/// Résultat standard d'un handler.
pub type ApiResult<T> = Result<T, ApiError>;

impl From<CoreError> for ApiError {
    fn from(err: CoreError) -> Self {
        Self(err)
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        Self(CoreError::Database(err))
    }
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    error: ErrorPayload<'a>,
}

#[derive(Serialize)]
struct ErrorPayload<'a> {
    code: &'static str,
    message: &'static str,
    details: Option<&'a FieldErrors>,
}

/// Statut HTTP associé à chaque code du contrat.
pub fn status_for(err: &CoreError) -> StatusCode {
    match err {
        CoreError::Validation(_) => StatusCode::UNPROCESSABLE_ENTITY,
        CoreError::Unauthenticated | CoreError::InvalidCredentials => StatusCode::UNAUTHORIZED,
        CoreError::NotFound | CoreError::LinkedinDisabled => StatusCode::NOT_FOUND,
        CoreError::Conflict(_)
        | CoreError::InterviewFinished
        | CoreError::LinkedinAlreadyLinked
        | CoreError::CannotUnlinkOnlyLogin => StatusCode::CONFLICT,
        CoreError::NotePrivate | CoreError::JobSearchReserved => StatusCode::FORBIDDEN,
        CoreError::LocalAiDesktopOnly | CoreError::AiKeyInvalid => StatusCode::BAD_REQUEST,
        // 409 : l'action est possible dès que la personne a ajouté sa clé.
        CoreError::AiNotConfigured => StatusCode::CONFLICT,
        // 503 et pas 502 : Cloudflare remplace les 502 de l'origine par sa
        // propre page HTML, et le message JSON n'arrivait plus au navigateur.
        CoreError::AiProvider(_)
        | CoreError::JobSearchUnavailable(_)
        | CoreError::MailUnavailable(_) => StatusCode::SERVICE_UNAVAILABLE,
        CoreError::PayloadTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
        CoreError::RateLimited => StatusCode::TOO_MANY_REQUESTS,
        CoreError::UnsupportedMedia => StatusCode::UNSUPPORTED_MEDIA_TYPE,
        CoreError::Database(_) | CoreError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let err = &self.0;
        // Le détail technique va dans les logs, jamais dans la réponse.
        match err {
            CoreError::Database(_) | CoreError::Internal(_) => {
                tracing::error!(error = %err, "request failed with an internal error");
            }
            CoreError::AiProvider(_) => {
                tracing::warn!(error = %err, "ai provider call failed");
            }
            CoreError::JobSearchUnavailable(_) => {
                tracing::warn!(error = %err, "job search failed");
            }
            CoreError::MailUnavailable(_) => {
                tracing::warn!(error = %err, "mail not sent");
            }
            _ => {}
        }
        let body = ErrorBody {
            error: ErrorPayload {
                code: err.code(),
                message: err.user_message(),
                details: err.details(),
            },
        };
        (status_for(err), Json(body)).into_response()
    }
}
