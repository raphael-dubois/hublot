//! Simulations d'entretien orales, tour par tour (contrat, section 4.9).
//!
//! La logique vit dans `hublot_core::interview::engine` ; ce module ne fait
//! que lire la requête (JSON ou multipart) et renvoyer la réponse.

use axum::Json;
use axum::extract::State;
use axum::extract::multipart::{Multipart, MultipartError, MultipartRejection};
use axum::http::StatusCode;
use hublot_core::domain::Page;
use hublot_core::domain::interview::{
    AnswerOutcome, FinishedInterview, MockInterview, MockInterviewDetail, MockInterviewQuery,
    NewMockInterview, StartedInterview,
};
use hublot_core::interview::MAX_AUDIO_BYTES;
use hublot_core::interview::engine::{self, AnswerContent, AnswerSubmission};
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, Validator, repo};

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody, QueryParams, ResourceId};
use crate::state::AppState;

/// `GET /api/mock-interviews?status=`, les plus récentes d'abord.
pub async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
    QueryParams(query): QueryParams<MockInterviewQuery>,
) -> ApiResult<Json<Page<MockInterview>>> {
    Ok(Json(
        repo::mock_interviews::list(&state.pool, auth_user.id(), &query).await?,
    ))
}

/// `POST /api/mock-interviews` 🤖 → `201 { interview, turn }` (question 0 et son audio).
pub async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewMockInterview>,
) -> ApiResult<(StatusCode, Json<StartedInterview>)> {
    let started = engine::start(&state.pool, &state.ai, &auth_user.user, input).await?;
    Ok((StatusCode::CREATED, Json(started)))
}

/// `GET /api/mock-interviews/{id}` : simulation, tours et évaluation.
pub async fn get(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<MockInterviewDetail>> {
    Ok(Json(engine::detail(&state.pool, auth_user.id(), id).await?))
}

/// `POST /api/mock-interviews/{id}/answer` 🤖 (multipart) : champs `index`,
/// `audio` (WAV mono 16 kHz) **ou** `text`, et `duration_ms` facultatif.
pub async fn answer(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    multipart: Result<Multipart, MultipartRejection>,
) -> ApiResult<Json<AnswerOutcome>> {
    let multipart =
        multipart.map_err(|_| ApiError(CoreError::field("body", msg::MULTIPART_EXPECTED)))?;
    let submission = read_submission(multipart).await?;
    Ok(Json(
        engine::answer(&state.pool, &state.ai, &auth_user.user, id, submission).await?,
    ))
}

/// `POST /api/mock-interviews/{id}/finish` 🤖 : évaluation (ou abandon).
pub async fn finish(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<FinishedInterview>> {
    Ok(Json(
        engine::finish(&state.pool, &state.ai, &auth_user.user, id).await?,
    ))
}

/// `DELETE /api/mock-interviews/{id}` → `204`.
pub async fn delete(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::mock_interviews::delete(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Lit les champs multipart. L'audio est lu morceau par morceau et n'est
/// jamais écrit sur disque ni en base.
///
/// Au-delà de `max_audio_bytes`, la suite de l'envoi est **lue puis jetée**
/// (sans être gardée en mémoire) avant de répondre `413`. Répondre en plein
/// envoi ferait fermer la connexion pendant que le client écrit encore : un
/// proxy (Vite, nginx, cloudflared) le vit comme une panne et renvoie un `502`
/// vide au navigateur. La limite de corps de la route (`UPLOAD_BODY_LIMIT`)
/// borne ce qui est ainsi lu.
async fn read_submission(mut multipart: Multipart) -> ApiResult<AnswerSubmission> {
    let mut index: Option<String> = None;
    let mut audio: Option<Vec<u8>> = None;
    let mut text: Option<String> = None;
    let mut duration: Option<String> = None;
    let mut audio_too_large = false;

    while let Some(mut field) = multipart.next_field().await.map_err(multipart_error)? {
        match field.name().unwrap_or_default() {
            "index" => index = Some(field.text().await.map_err(multipart_error)?),
            "text" => text = Some(field.text().await.map_err(multipart_error)?),
            "duration_ms" => duration = Some(field.text().await.map_err(multipart_error)?),
            "audio" => {
                let mut bytes = Vec::new();
                while let Some(chunk) = field.chunk().await.map_err(multipart_error)? {
                    if audio_too_large {
                        continue;
                    }
                    if bytes.len() + chunk.len() > MAX_AUDIO_BYTES {
                        audio_too_large = true;
                        bytes = Vec::new();
                        continue;
                    }
                    bytes.extend_from_slice(&chunk);
                }
                if !audio_too_large {
                    audio = Some(bytes);
                }
            }
            // Champ inconnu : ignoré (compatibilité ascendante).
            _ => {}
        }
    }
    if audio_too_large {
        return Err(CoreError::PayloadTooLarge.into());
    }

    let mut v = Validator::new();
    let index = match index.as_deref().map(str::trim) {
        None | Some("") => {
            v.add("index", msg::REQUIRED);
            0
        }
        Some(raw) => raw.parse::<i32>().unwrap_or_else(|_| {
            v.add("index", msg::INVALID_VALUE);
            0
        }),
    };
    let duration_ms = match duration.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(raw) => match raw.parse::<i32>() {
            Ok(ms) if ms >= 0 => Some(ms),
            _ => {
                v.add("duration_ms", msg::INVALID_VALUE);
                None
            }
        },
    };
    let text = text.filter(|t| !t.trim().is_empty());
    let audio = audio.filter(|a| !a.is_empty());
    let content = match (audio, text) {
        (Some(audio), None) => Some(AnswerContent::Audio(audio)),
        (None, Some(text)) => Some(AnswerContent::Text(text)),
        (None, None) => {
            v.add("audio", msg::ANSWER_REQUIRED);
            None
        }
        (Some(_), Some(_)) => {
            v.add("audio", msg::ANSWER_EXCLUSIVE);
            None
        }
    };
    v.finish()?;
    Ok(AnswerSubmission {
        index,
        content: content.ok_or_else(|| CoreError::field("audio", msg::ANSWER_REQUIRED))?,
        duration_ms,
    })
}

/// Erreur de lecture multipart : `413` si le corps est trop gros, sinon `422`.
fn multipart_error(err: MultipartError) -> ApiError {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError(CoreError::PayloadTooLarge)
    } else {
        ApiError(CoreError::field("body", msg::MULTIPART_EXPECTED))
    }
}
