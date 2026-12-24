//! Lecture d'un fichier envoyé par formulaire (`multipart/form-data`) : une
//! réponse orale ou un CV.

use axum::extract::multipart::{Field, MultipartError};
use axum::http::StatusCode;
use hublot_core::CoreError;

use crate::error::ApiError;

/// Lit un fichier en mémoire, morceau par morceau : rien n'est écrit sur le
/// disque ni en base. `None` s'il dépasse `max_bytes`.
///
/// Au-delà de cette taille, la suite de l'envoi est **lue puis jetée** (sans
/// être gardée en mémoire) avant que la route ne réponde `413`. Répondre en
/// plein envoi ferait fermer la connexion pendant que le client écrit encore :
/// un proxy (Vite, nginx, cloudflared) le vit comme une panne et renvoie un
/// `502` vide au navigateur. La limite de corps de la route borne ce qui est
/// ainsi lu.
pub async fn read_file(
    mut field: Field<'_>,
    max_bytes: usize,
) -> Result<Option<Vec<u8>>, MultipartError> {
    let mut file = Some(Vec::new());
    while let Some(chunk) = field.chunk().await? {
        file = file.filter(|bytes| bytes.len() + chunk.len() <= max_bytes);
        if let Some(bytes) = &mut file {
            bytes.extend_from_slice(&chunk);
        }
    }
    Ok(file)
}

/// Formulaire illisible : `413` si le corps dépasse la limite de la route,
/// sinon `422` sur `field`, avec un message qui dit quoi envoyer.
pub fn read_error(err: MultipartError, field: &str, message: &str) -> ApiError {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError(CoreError::PayloadTooLarge)
    } else {
        ApiError(CoreError::field(field, message))
    }
}
