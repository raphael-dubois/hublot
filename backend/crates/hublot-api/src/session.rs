//! Cookie de session `hublot_session` (contrat, section 1.1).
//!
//! `HttpOnly` (inaccessible au JavaScript), `SameSite=Lax`, `Path=/`,
//! `Secure` en production, durée `SESSION_TTL_DAYS` (30 jours par défaut).

use axum_extra::extract::cookie::{Cookie, SameSite};
use hublot_core::{CoreResult, auth, repo};
use sqlx::PgExecutor;
use time::{OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::config::Config;

/// Nom du cookie de session défini par le contrat.
pub const SESSION_COOKIE: &str = "hublot_session";

/// Crée une session en base et renvoie le cookie à poser sur la réponse.
pub async fn open(
    executor: impl PgExecutor<'_>,
    config: &Config,
    user_id: Uuid,
) -> CoreResult<Cookie<'static>> {
    let token = auth::new_session_token();
    let expires_at = OffsetDateTime::now_utc() + SignedDuration::days(config.session_ttl_days);
    repo::sessions::create(executor, &token.hash, user_id, expires_at).await?;
    Ok(session_cookie(token.value, config))
}

/// Cookie portant le jeton de session.
pub fn session_cookie(token: String, config: &Config) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE, token))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        .secure(config.is_production())
        .max_age(cookie::time::Duration::days(config.session_ttl_days))
        .build()
}

/// Cookie qui efface la session côté navigateur (`Max-Age=0`).
pub fn removal_cookie(config: &Config) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE, ""))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        .secure(config.is_production())
        .max_age(cookie::time::Duration::ZERO)
        .build()
}
