//! Import d'un CV dans le profil (contrat, section 4.3).

use axum::extract::State;
use axum::extract::multipart::{Multipart, MultipartError, MultipartRejection};
use axum::routing::post;
use axum::{Json, Router};
use hublot_core::CoreError;
use hublot_core::ai::cv_reading::{self, MAX_CV_BYTES};
use hublot_core::domain::profile::ProfileDraft;
use hublot_core::messages::field as msg;

use crate::error::{ApiError, ApiResult};
use crate::extract::AuthUser;
use crate::state::AppState;
use crate::upload;

/// Route de l'import. Sa limite de taille est posée dans `routes/mod.rs`.
pub fn routes() -> Router<AppState> {
    Router::new().route("/api/profile/import", post(import))
}

/// `POST /api/profile/import` 🤖 (multipart, champ `file`) : propose un profil
/// d'après un CV en PDF. Rien n'est enregistré : ni le profil, que la personne
/// relit d'abord, ni le fichier, oublié dès la réponse.
async fn import(
    State(state): State<AppState>,
    auth_user: AuthUser,
    multipart: Result<Multipart, MultipartRejection>,
) -> ApiResult<Json<ProfileDraft>> {
    let cv = read_form(multipart).await?;
    let ai = state.ai.acquire(&state.pool, auth_user.id()).await?;
    // Seulement une fois le fichier reçu : un envoi lent n'occupe pas de place.
    let _place = state.cv_gate.enter().await?;
    Ok(Json(cv_reading::read_cv(&ai, cv).await?))
}

/// Lit le champ `file` et vérifie que c'est un PDF. Un fichier trop lourd est
/// lu jusqu'au bout avant le `413` (voir [`upload::read_file`]).
async fn read_form(multipart: Result<Multipart, MultipartRejection>) -> ApiResult<Vec<u8>> {
    let mut multipart =
        multipart.map_err(|_| ApiError(CoreError::field("file", msg::CV_REQUIRED)))?;
    let mut cv = Vec::new();
    let mut too_large = false;
    while let Some(field) = multipart.next_field().await.map_err(unreadable)? {
        if field.name() != Some("file") {
            continue;
        }
        match upload::read_file(field, MAX_CV_BYTES)
            .await
            .map_err(unreadable)?
        {
            Some(file) => cv = file,
            None => too_large = true,
        }
    }
    if too_large {
        return Err(CoreError::PayloadTooLarge.into());
    }
    cv_reading::check_pdf(&cv)?;
    Ok(cv)
}

fn unreadable(err: MultipartError) -> ApiError {
    upload::read_error(err, "file", msg::CV_REQUIRED)
}
