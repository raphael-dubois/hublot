//! Connexion LinkedIn (OpenID Connect), contrat section 4.2.
//!
//! - `GET /api/auth/linkedin/start?mode=login|link` : `302` vers LinkedIn, avec
//!   `state` et `nonce` gardés dans un **cookie signé** de 10 minutes ;
//! - `GET /api/auth/linkedin/callback` : vérifie le `state`, échange le code
//!   côté serveur, puis `302` vers
//!   `{FRONTEND_URL}/auth/linkedin/done?status=success&new_user=…&mode=…`
//!   ou `?status=error&code=<CODE>` ;
//! - `DELETE /api/auth/linkedin` : délie le compte (`409` s'il n'a pas de mot de passe).
//!
//! Sans `LINKEDIN_CLIENT_ID`, ces trois routes renvoient `404 LINKEDIN_DISABLED`.

use std::str::FromStr;

use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite, SignedCookieJar};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hublot_core::domain::serde_ext::empty_as_none;
use hublot_core::repo::users::NewUser;
use hublot_core::{CoreError, repo};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, QueryParams};
use crate::linkedin::{LinkedInIdentity, authorization_url};
use crate::session;
use crate::state::AppState;

/// Cookie signé qui mémorise la tentative de connexion en cours.
const OAUTH_COOKIE: &str = "hublot_oauth";
/// Le cookie n'est envoyé qu'aux routes LinkedIn.
const OAUTH_COOKIE_PATH: &str = "/api/auth/linkedin";
/// Durée de validité d'une tentative de connexion (secondes).
const OAUTH_COOKIE_SECONDS: i64 = 600;

/// `mode=login` (se connecter) ou `mode=link` (lier depuis les paramètres).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkedInMode {
    Login,
    Link,
}

impl LinkedInMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Link => "link",
        }
    }
}

impl FromStr for LinkedInMode {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "login" => Ok(Self::Login),
            "link" => Ok(Self::Link),
            other => Err(format!("unknown mode `{other}`")),
        }
    }
}

/// Paramètres de `/start`.
#[derive(Debug, Deserialize)]
pub struct StartQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    mode: Option<LinkedInMode>,
}

/// Paramètres renvoyés par LinkedIn sur l'URL de retour.
#[derive(Debug, Deserialize)]
pub struct CallbackQuery {
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

/// Tentative de connexion mémorisée dans le cookie signé.
#[derive(Debug, Clone, PartialEq, Eq)]
struct PendingLogin {
    state: String,
    nonce: String,
    mode: LinkedInMode,
    /// Utilisateur connecté au moment du `mode=link`.
    user_id: Option<Uuid>,
}

impl PendingLogin {
    /// `state.nonce.mode.user_id` : `state` et `nonce` sont en base64url (sans point).
    fn encode(&self) -> String {
        format!(
            "{}.{}.{}.{}",
            self.state,
            self.nonce,
            self.mode.as_str(),
            self.user_id
                .map_or_else(|| "-".to_owned(), |id| id.to_string())
        )
    }

    fn decode(value: &str) -> Option<Self> {
        let mut parts = value.split('.');
        let state = parts.next()?.to_owned();
        let nonce = parts.next()?.to_owned();
        let mode = parts.next()?.parse().ok()?;
        let user_id = match parts.next()? {
            "-" => None,
            id => Some(Uuid::parse_str(id).ok()?),
        };
        Some(Self {
            state,
            nonce,
            mode,
            user_id,
        })
    }
}

/// Jeton aléatoire de 32 octets, encodé en base64url.
fn random_token() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}

/// Réponse `302 Found` (le contrat impose 302, pas 303 ni 307).
fn found(location: &str) -> Response {
    (StatusCode::FOUND, [(header::LOCATION, location.to_owned())]).into_response()
}

fn oauth_cookie(value: String, secure: bool, max_age_seconds: i64) -> Cookie<'static> {
    Cookie::build((OAUTH_COOKIE, value))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path(OAUTH_COOKIE_PATH)
        .secure(secure)
        .max_age(cookie::time::Duration::seconds(max_age_seconds))
        .build()
}

/// `GET /api/auth/linkedin/start?mode=login|link` → `302` vers LinkedIn.
pub async fn start(
    State(state): State<AppState>,
    jar: SignedCookieJar,
    auth_user: Result<AuthUser, ApiError>,
    QueryParams(query): QueryParams<StartQuery>,
) -> ApiResult<(SignedCookieJar, Response)> {
    let config = state
        .config
        .linkedin
        .as_ref()
        .ok_or(ApiError(CoreError::LinkedinDisabled))?;
    let mode = query.mode.unwrap_or(LinkedInMode::Login);
    let user_id = match mode {
        // Lier un compte exige d'être connecté.
        LinkedInMode::Link => Some(auth_user?.id()),
        LinkedInMode::Login => None,
    };
    let pending = PendingLogin {
        state: random_token(),
        nonce: random_token(),
        mode,
        user_id,
    };
    let location = authorization_url(config, &pending.state, &pending.nonce);
    let cookie = oauth_cookie(
        pending.encode(),
        state.config.is_production(),
        OAUTH_COOKIE_SECONDS,
    );
    Ok((jar.add(cookie), found(&location)))
}

/// `GET /api/auth/linkedin/callback` → `302` vers le frontend (succès ou code d'erreur).
pub async fn callback(
    State(state): State<AppState>,
    signed_jar: SignedCookieJar,
    session_jar: CookieJar,
    auth_user: Result<AuthUser, ApiError>,
    QueryParams(query): QueryParams<CallbackQuery>,
) -> ApiResult<(SignedCookieJar, CookieJar, Response)> {
    if state.config.linkedin.is_none() {
        return Err(CoreError::LinkedinDisabled.into());
    }
    let pending = signed_jar
        .get(OAUTH_COOKIE)
        .and_then(|cookie| PendingLogin::decode(cookie.value()));
    // La tentative est à usage unique : le cookie est effacé dans tous les cas.
    let signed_jar = signed_jar.add(oauth_cookie(String::new(), state.config.is_production(), 0));
    let frontend = &state.config.frontend_url;

    match complete(&state, pending, query, auth_user.ok()).await {
        Ok((session_cookie, new_user, mode)) => {
            let session_jar = match session_cookie {
                Some(cookie) => session_jar.add(cookie),
                None => session_jar,
            };
            let location = format!(
                "{frontend}/auth/linkedin/done?status=success&new_user={new_user}&mode={}",
                mode.as_str()
            );
            Ok((signed_jar, session_jar, found(&location)))
        }
        Err(code) => {
            let location = format!("{frontend}/auth/linkedin/done?status=error&code={code}");
            Ok((signed_jar, session_jar, found(&location)))
        }
    }
}

/// Termine la connexion. `Err` = code d'erreur transmis au frontend.
async fn complete(
    state: &AppState,
    pending: Option<PendingLogin>,
    query: CallbackQuery,
    auth_user: Option<AuthUser>,
) -> Result<(Option<Cookie<'static>>, bool, LinkedInMode), &'static str> {
    let pending = pending.ok_or("LINKEDIN_STATE_INVALID")?;
    if let Some(error) = &query.error {
        tracing::info!(%error, "linkedin authorization refused");
        return Err(if error.starts_with("user_cancelled") {
            "LINKEDIN_CANCELLED"
        } else {
            "LINKEDIN_ERROR"
        });
    }
    // Protection CSRF : le `state` reçu doit être celui que nous avons émis.
    if query.state.as_deref() != Some(pending.state.as_str()) {
        return Err("LINKEDIN_STATE_INVALID");
    }
    let code = query.code.as_deref().ok_or("LINKEDIN_ERROR")?;
    let client = state.linkedin.as_ref().ok_or("LINKEDIN_DISABLED")?;
    let identity = client.authenticate(code).await.map_err(|err| {
        tracing::warn!(error = %err, "linkedin authentication failed");
        "LINKEDIN_ERROR"
    })?;
    // Protection anti-rejeu : si LinkedIn renvoie le nonce, il doit correspondre.
    if identity
        .nonce
        .as_deref()
        .is_some_and(|nonce| nonce != pending.nonce)
    {
        return Err("LINKEDIN_STATE_INVALID");
    }

    match pending.mode {
        LinkedInMode::Link => {
            let user = auth_user
                .filter(|user| Some(user.id()) == pending.user_id)
                .ok_or("UNAUTHENTICATED")?;
            link(state, user.id(), &identity).await?;
            Ok((None, false, LinkedInMode::Link))
        }
        LinkedInMode::Login => {
            let (user_id, new_user) = login_or_register(state, &identity).await?;
            let cookie = session::open(&state.pool, &state.config, user_id)
                .await
                .map_err(|_| "INTERNAL")?;
            Ok((Some(cookie), new_user, LinkedInMode::Login))
        }
    }
}

/// `mode=link` : rattache le compte LinkedIn à l'utilisateur connecté.
async fn link(
    state: &AppState,
    user_id: Uuid,
    identity: &LinkedInIdentity,
) -> Result<(), &'static str> {
    match repo::users::find_by_linkedin_sub(&state.pool, &identity.sub).await {
        Ok(Some(owner)) if owner.id != user_id => Err("LINKEDIN_ALREADY_LINKED"),
        Ok(Some(_)) => Ok(()),
        Ok(None) => repo::users::link_linkedin(
            &state.pool,
            user_id,
            &identity.sub,
            identity.picture.as_deref(),
        )
        .await
        .map(|_| ())
        .map_err(|err| error_code(&err)),
        Err(_) => Err("INTERNAL"),
    }
}

/// `mode=login` : compte déjà lié, sinon compte existant avec le même e-mail
/// **vérifié** par LinkedIn (on lie), sinon nouveau compte sans mot de passe.
async fn login_or_register(
    state: &AppState,
    identity: &LinkedInIdentity,
) -> Result<(Uuid, bool), &'static str> {
    let pool = &state.pool;
    if let Some(user) = repo::users::find_by_linkedin_sub(pool, &identity.sub)
        .await
        .map_err(|_| "INTERNAL")?
    {
        return Ok((user.id, false));
    }

    let email = identity
        .email
        .as_deref()
        .map(hublot_core::domain::user::normalize_email)
        .filter(|email| !email.is_empty())
        .ok_or("LINKEDIN_EMAIL_MISSING")?;
    if identity.email_verified
        && let Some(user_id) = repo::users::find_id_by_email(pool, &email)
            .await
            .map_err(|_| "INTERNAL")?
    {
        repo::users::link_linkedin(pool, user_id, &identity.sub, identity.picture.as_deref())
            .await
            .map_err(|err| error_code(&err))?;
        return Ok((user_id, false));
    }

    let display_name: String = identity
        .name
        .clone()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| email.split('@').next().unwrap_or("Hublot").to_owned())
        .chars()
        .take(80)
        .collect();
    let mut tx = pool.begin().await.map_err(|_| "INTERNAL")?;
    let user = repo::users::create(
        &mut *tx,
        &NewUser {
            email: &email,
            password_hash: None,
            display_name: display_name.trim(),
            avatar_url: identity.picture.as_deref(),
            linkedin_sub: Some(&identity.sub),
        },
    )
    .await
    .map_err(|err| error_code(&err))?;
    repo::profiles::create_empty(&mut *tx, user.id)
        .await
        .map_err(|_| "INTERNAL")?;
    tx.commit().await.map_err(|_| "INTERNAL")?;
    tracing::info!(user_id = %user.id, "account created with linkedin");
    Ok((user.id, true))
}

/// Code transmis au frontend pour une erreur métier.
fn error_code(err: &CoreError) -> &'static str {
    match err {
        CoreError::LinkedinAlreadyLinked => "LINKEDIN_ALREADY_LINKED",
        // E-mail déjà utilisé par un compte, mais non vérifié par LinkedIn.
        CoreError::Conflict(_) => "CONFLICT",
        _ => "INTERNAL",
    }
}

/// `DELETE /api/auth/linkedin` → `204` ; `409 CANNOT_UNLINK_ONLY_LOGIN` si le
/// compte n'a pas de mot de passe (il ne pourrait plus se connecter).
pub async fn unlink(
    State(state): State<AppState>,
    auth_user: Result<AuthUser, ApiError>,
) -> ApiResult<StatusCode> {
    if state.config.linkedin.is_none() {
        return Err(CoreError::LinkedinDisabled.into());
    }
    let auth_user = auth_user?;
    if !auth_user.user.has_password {
        return Err(CoreError::CannotUnlinkOnlyLogin.into());
    }
    repo::users::unlink_linkedin(&state.pool, auth_user.id()).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_login_round_trips() {
        let pending = PendingLogin {
            state: random_token(),
            nonce: random_token(),
            mode: LinkedInMode::Link,
            user_id: Some(Uuid::new_v4()),
        };
        assert_eq!(
            PendingLogin::decode(&pending.encode()),
            Some(pending.clone())
        );
        let login = PendingLogin {
            user_id: None,
            mode: LinkedInMode::Login,
            ..pending
        };
        assert_eq!(PendingLogin::decode(&login.encode()), Some(login));
        assert_eq!(PendingLogin::decode("garbage"), None);
    }
}
