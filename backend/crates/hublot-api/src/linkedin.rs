//! Client « Sign In with LinkedIn using OpenID Connect ».
//!
//! Déroulé (flux « authorization code ») :
//! 1. le navigateur est redirigé vers l'URL d'autorisation de LinkedIn avec
//!    `state` (anti-CSRF) et `nonce` (anti-rejeu), mémorisés dans un cookie
//!    signé de courte durée ;
//! 2. LinkedIn renvoie un `code` sur `LINKEDIN_REDIRECT_URI` ;
//! 3. le serveur échange ce code contre un jeton (avec le secret, jamais
//!    exposé au navigateur), vérifie l'`id_token` s'il est présent (émetteur,
//!    audience, expiration, nonce), puis lit le profil sur `userinfo`.
//!
//! Le trait [`OidcClient`] permet de remplacer LinkedIn par un faux client
//! dans les tests (aucun appel réseau).

use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Deserialize;

use crate::config::LinkedInConfig;

/// Page d'autorisation de LinkedIn.
pub const AUTHORIZATION_URL: &str = "https://www.linkedin.com/oauth/v2/authorization";
/// Échange du code contre un jeton (POST, formulaire).
pub const TOKEN_URL: &str = "https://www.linkedin.com/oauth/v2/accessToken";
/// Profil OpenID Connect de l'utilisateur.
pub const USERINFO_URL: &str = "https://api.linkedin.com/v2/userinfo";
/// Émetteur attendu dans l'`id_token`.
pub const ISSUER: &str = "https://www.linkedin.com";
/// Scopes demandés : nom, photo et e-mail uniquement.
pub const SCOPES: &str = "openid profile email";

/// Identité LinkedIn obtenue après l'échange du code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedInIdentity {
    /// Identifiant stable du membre (`sub`).
    pub sub: String,
    pub name: Option<String>,
    pub picture: Option<String>,
    pub email: Option<String>,
    /// Vrai seulement si LinkedIn déclare l'e-mail vérifié.
    pub email_verified: bool,
    /// `nonce` relu dans l'`id_token` (s'il y figure).
    pub nonce: Option<String>,
}

/// Échec de la connexion LinkedIn (détail technique, journalisé seulement).
#[derive(Debug, thiserror::Error)]
pub enum LinkedInError {
    #[error("token exchange failed: {0}")]
    TokenExchange(String),
    #[error("invalid id_token: {0}")]
    InvalidIdToken(String),
    #[error("userinfo request failed: {0}")]
    Userinfo(String),
}

/// Fournisseur OpenID Connect (LinkedIn en production, faux client en test).
#[async_trait]
pub trait OidcClient: Send + Sync {
    /// Échange le `code` reçu sur l'URL de retour contre l'identité du membre.
    async fn authenticate(&self, code: &str) -> Result<LinkedInIdentity, LinkedInError>;
}

/// URL d'autorisation vers laquelle rediriger le navigateur.
pub fn authorization_url(config: &LinkedInConfig, state: &str, nonce: &str) -> String {
    let query = form_urlencoded::Serializer::new(String::new())
        .append_pair("response_type", "code")
        .append_pair("client_id", &config.client_id)
        .append_pair("redirect_uri", &config.redirect_uri)
        .append_pair("state", state)
        .append_pair("scope", SCOPES)
        .append_pair("nonce", nonce)
        .finish()
        // Les espaces des scopes deviennent `%20` (comme dans la doc LinkedIn).
        .replace('+', "%20");
    format!("{AUTHORIZATION_URL}?{query}")
}

/// Revendications de l'`id_token` utiles à Hublot.
#[derive(Debug, Clone, Deserialize)]
pub struct IdTokenClaims {
    pub iss: String,
    #[serde(deserialize_with = "audience")]
    pub aud: Vec<String>,
    pub sub: String,
    pub exp: i64,
    #[serde(default)]
    pub nonce: Option<String>,
}

/// `aud` peut être une chaîne ou une liste de chaînes.
fn audience<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Vec<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Audience {
        One(String),
        Many(Vec<String>),
    }
    Ok(match Audience::deserialize(deserializer)? {
        Audience::One(value) => vec![value],
        Audience::Many(values) => values,
    })
}

/// Lit et vérifie l'`id_token` : émetteur, audience et expiration.
///
/// La signature n'est pas revérifiée : le jeton vient d'être reçu
/// directement de LinkedIn par le serveur, en HTTPS (cas prévu par OpenID
/// Connect Core, §3.1.3.7, où la validation TLS suffit).
pub fn decode_id_token(
    token: &str,
    client_id: &str,
    now_unix: i64,
) -> Result<IdTokenClaims, LinkedInError> {
    let payload = token
        .split('.')
        .nth(1)
        .ok_or_else(|| LinkedInError::InvalidIdToken("not a JWT".to_owned()))?;
    let bytes = URL_SAFE_NO_PAD
        .decode(payload.trim_end_matches('='))
        .map_err(|_| LinkedInError::InvalidIdToken("payload is not base64url".to_owned()))?;
    let claims: IdTokenClaims = serde_json::from_slice(&bytes)
        .map_err(|err| LinkedInError::InvalidIdToken(format!("unexpected claims: {err}")))?;
    if claims.iss != ISSUER {
        return Err(LinkedInError::InvalidIdToken(
            "unexpected issuer".to_owned(),
        ));
    }
    if !claims.aud.iter().any(|aud| aud == client_id) {
        return Err(LinkedInError::InvalidIdToken(
            "unexpected audience".to_owned(),
        ));
    }
    if claims.exp <= now_unix {
        return Err(LinkedInError::InvalidIdToken("token expired".to_owned()));
    }
    Ok(claims)
}

/// Client LinkedIn réel (HTTPS).
pub struct LinkedInClient {
    http: reqwest::Client,
    config: LinkedInConfig,
}

impl LinkedInClient {
    /// Crée le client à partir de la configuration de l'application LinkedIn.
    pub fn new(http: reqwest::Client, config: LinkedInConfig) -> Self {
        Self { http, config }
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    id_token: Option<String>,
}

#[derive(Deserialize)]
struct Userinfo {
    sub: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    given_name: Option<String>,
    #[serde(default)]
    family_name: Option<String>,
    #[serde(default)]
    picture: Option<String>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    email_verified: Option<bool>,
}

#[async_trait]
impl OidcClient for LinkedInClient {
    async fn authenticate(&self, code: &str) -> Result<LinkedInIdentity, LinkedInError> {
        let token: TokenResponse = self
            .http
            .post(TOKEN_URL)
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", &self.config.redirect_uri),
                ("client_id", &self.config.client_id),
                ("client_secret", &self.config.client_secret),
            ])
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|err| LinkedInError::TokenExchange(err.to_string()))?
            .json()
            .await
            .map_err(|err| LinkedInError::TokenExchange(err.to_string()))?;

        let claims = match &token.id_token {
            Some(id_token) => Some(decode_id_token(
                id_token,
                &self.config.client_id,
                chrono::Utc::now().timestamp(),
            )?),
            None => None,
        };

        let info: Userinfo = self
            .http
            .get(USERINFO_URL)
            .bearer_auth(&token.access_token)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|err| LinkedInError::Userinfo(err.to_string()))?
            .json()
            .await
            .map_err(|err| LinkedInError::Userinfo(err.to_string()))?;

        if let Some(claims) = &claims
            && claims.sub != info.sub
        {
            return Err(LinkedInError::InvalidIdToken("sub mismatch".to_owned()));
        }
        let name = info.name.or_else(|| {
            let full = format!(
                "{} {}",
                info.given_name.unwrap_or_default(),
                info.family_name.unwrap_or_default()
            );
            let full = full.trim().to_owned();
            (!full.is_empty()).then_some(full)
        });
        Ok(LinkedInIdentity {
            sub: info.sub,
            name,
            picture: info.picture,
            email: info.email,
            email_verified: info.email_verified.unwrap_or(false),
            nonce: claims.and_then(|c| c.nonce),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jwt(claims: serde_json::Value) -> String {
        format!(
            "{}.{}.signature",
            URL_SAFE_NO_PAD.encode(br#"{"alg":"RS256"}"#),
            URL_SAFE_NO_PAD.encode(claims.to_string())
        )
    }

    #[test]
    fn authorization_url_carries_every_parameter() {
        let config = LinkedInConfig {
            client_id: "client-123".into(),
            client_secret: "secret".into(),
            redirect_uri: "http://localhost:5173/api/auth/linkedin/callback".into(),
        };
        let url = authorization_url(&config, "st4te", "n0nce");
        assert!(url.starts_with("https://www.linkedin.com/oauth/v2/authorization?"));
        assert!(url.contains("response_type=code"));
        assert!(url.contains("client_id=client-123"));
        assert!(url.contains(
            "redirect_uri=http%3A%2F%2Flocalhost%3A5173%2Fapi%2Fauth%2Flinkedin%2Fcallback"
        ));
        assert!(url.contains("scope=openid%20profile%20email"));
        assert!(url.contains("state=st4te"));
        assert!(url.contains("nonce=n0nce"));
        assert!(!url.contains("secret"));
    }

    #[test]
    fn id_token_checks_issuer_audience_and_expiry() {
        let good = jwt(serde_json::json!({
            "iss": ISSUER, "aud": "client-123", "sub": "abc", "exp": 2_000, "nonce": "n0nce"
        }));
        let claims = decode_id_token(&good, "client-123", 1_000).unwrap();
        assert_eq!(claims.nonce.as_deref(), Some("n0nce"));

        assert!(decode_id_token(&good, "other-client", 1_000).is_err());
        assert!(decode_id_token(&good, "client-123", 3_000).is_err());
        let wrong_issuer = jwt(serde_json::json!({
            "iss": "https://evil.example", "aud": ["client-123"], "sub": "abc", "exp": 2_000
        }));
        assert!(decode_id_token(&wrong_issuer, "client-123", 1_000).is_err());
        assert!(decode_id_token("not-a-jwt", "client-123", 1_000).is_err());
    }
}
