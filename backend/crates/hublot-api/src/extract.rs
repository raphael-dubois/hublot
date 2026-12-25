//! Extracteurs Axum propres à Hublot.
//!
//! - [`AuthUser`] : exige une session valide (sinon `401 UNAUTHENTICATED`) ;
//! - [`JsonBody`] : JSON désérialisé avec des erreurs au format du contrat
//!   (`422 VALIDATION_ERROR` avec le nom du champ fautif) ;
//! - [`QueryParams`] : paramètres de requête, mêmes erreurs ;
//! - [`ResourceId`] : identifiant UUID dans le chemin (`404` s'il est invalide).

use axum::body::Bytes;
use axum::extract::{FromRequest, FromRequestParts, Path, Request};
use axum::http::StatusCode;
use axum::http::request::Parts;
use axum_extra::extract::cookie::CookieJar;
use hublot_core::domain::user::User;
use hublot_core::messages::field as msg;
use hublot_core::{CoreError, auth, repo};
use serde::de::DeserializeOwned;
use uuid::Uuid;

use crate::error::ApiError;
use crate::session::SESSION_COOKIE;
use crate::state::AppState;

/// Utilisateur connecté, retrouvé grâce au cookie `hublot_session`.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user: User,
    /// Hash du jeton de la session courante (pour la déconnexion).
    pub token_hash: Vec<u8>,
}

impl AuthUser {
    /// Identifiant de l'utilisateur connecté.
    pub fn id(&self) -> Uuid {
        self.user.id
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar
            .get(SESSION_COOKIE)
            .map(|cookie| cookie.value().to_owned())
            .filter(|value| !value.is_empty())
            .ok_or(ApiError(CoreError::Unauthenticated))?;
        let token_hash = auth::hash_session_token(&token);
        let user = repo::sessions::find_user(&state.pool, &token_hash)
            .await?
            .ok_or(ApiError(CoreError::Unauthenticated))?;
        Ok(Self { user, token_hash })
    }
}

/// Corps JSON désérialisé en `T`. Un corps vide est lu comme `{}`.
#[derive(Debug)]
pub struct JsonBody<T>(pub T);

impl<T, S> FromRequest<S> for JsonBody<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request(request: Request, state: &S) -> Result<Self, ApiError> {
        let bytes = Bytes::from_request(request, state)
            .await
            .map_err(|rejection| {
                if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE {
                    ApiError(CoreError::PayloadTooLarge)
                } else {
                    ApiError(CoreError::field("body", msg::INVALID_JSON))
                }
            })?;
        parse_json(&bytes).map(JsonBody)
    }
}

/// Désérialise du JSON en indiquant le champ fautif dans `error.details`.
pub fn parse_json<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, ApiError> {
    let body: &[u8] = if bytes.iter().all(u8::is_ascii_whitespace) {
        b"{}"
    } else {
        bytes
    };
    let mut deserializer = serde_json::Deserializer::from_slice(body);
    serde_path_to_error::deserialize(&mut deserializer).map_err(|err| {
        let message = if err.inner().is_syntax() || err.inner().is_eof() {
            msg::INVALID_JSON
        } else {
            msg::INVALID_VALUE
        };
        ApiError(CoreError::field(
            &top_level_field(&err.path().to_string()),
            message,
        ))
    })
}

/// Paramètres de requête (`?status=applied&q=rust`) désérialisés en `T`.
#[derive(Debug)]
pub struct QueryParams<T>(pub T);

impl<T, S> FromRequestParts<S> for QueryParams<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, ApiError> {
        parse_query(parts.uri.query().unwrap_or_default()).map(QueryParams)
    }
}

/// Désérialise des paramètres écrits comme dans une adresse, en indiquant le
/// paramètre fautif dans `error.details`.
pub fn parse_query<T: DeserializeOwned>(query: &str) -> Result<T, ApiError> {
    let deserializer =
        serde_urlencoded::Deserializer::new(form_urlencoded::parse(query.as_bytes()));
    serde_path_to_error::deserialize(deserializer).map_err(|err| {
        ApiError(CoreError::field(
            &top_level_field(&err.path().to_string()),
            msg::INVALID_VALUE,
        ))
    })
}

/// Identifiant de ressource dans le chemin : un UUID mal formé ne peut
/// désigner aucune ressource, d'où `404 NOT_FOUND` (et non `400`).
#[derive(Debug, Clone, Copy)]
pub struct ResourceId(pub Uuid);

impl<S: Send + Sync> FromRequestParts<S> for ResourceId {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, ApiError> {
        let Path(raw) = Path::<String>::from_request_parts(parts, state)
            .await
            .map_err(|_| ApiError(CoreError::NotFound))?;
        Uuid::parse_str(&raw)
            .map(ResourceId)
            .map_err(|_| ApiError(CoreError::NotFound))
    }
}

/// `experiences[0].start_date` → `experiences` ; chemin vide → `body`.
fn top_level_field(path: &str) -> String {
    let field = path.split(['.', '[']).next().unwrap_or_default().trim();
    if field.is_empty() || field == "?" {
        "body".to_owned()
    } else {
        field.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Debug, Deserialize)]
    #[allow(dead_code)]
    struct Sample {
        status: Option<hublot_core::domain::ApplicationStatus>,
        tags: Option<Vec<String>>,
    }

    fn details(err: ApiError) -> Vec<(String, String)> {
        err.0
            .details()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }

    #[test]
    fn invalid_enum_names_the_field() {
        let err = parse_json::<Sample>(br#"{"status":"nope"}"#).unwrap_err();
        assert_eq!(
            details(err),
            vec![("status".into(), msg::INVALID_VALUE.into())]
        );
    }

    #[test]
    fn nested_errors_report_the_top_level_field() {
        let err = parse_json::<Sample>(br#"{"tags":["a", 3]}"#).unwrap_err();
        assert_eq!(details(err)[0].0, "tags");
    }

    #[test]
    fn syntax_errors_report_the_body() {
        let err = parse_json::<Sample>(b"{not json").unwrap_err();
        assert_eq!(
            details(err),
            vec![("body".into(), msg::INVALID_JSON.into())]
        );
    }

    #[test]
    fn empty_body_is_an_empty_object() {
        let sample = parse_json::<Sample>(b"  ").unwrap();
        assert!(sample.status.is_none());
    }
}
