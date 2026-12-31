//! Entrer avec l'accord de la personne (OAuth 2.1, tel que le demande MCP).
//!
//! 1. L'agent se présente ([`identify`]) et demande l'accès ([`request_access`]). Rien
//!    n'est écrit en base : la demande circule, signée, jusqu'à la page d'accord.
//! 2. La personne la lit ([`read_request`]), puis accepte ([`accept`]) ou refuse
//!    ([`refuse`]). Son navigateur retourne chez l'agent, avec un code.
//! 3. L'agent échange ce code contre une heure d'accès, puis en redemande ([`exchange`]).
//!
//! Un agent n'a pas de secret à lui : ce qui protège l'échange, c'est PKCE. Le code ne
//! sert qu'à celui qui a posé la question, même s'il est lu en chemin.
//!
//! Les explications des erreurs sont en anglais : elles s'adressent à qui programme
//! l'agent, jamais à la personne.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use crate::agents::directory::{self, ClientDirectory};
use crate::auth;
use crate::crypto::SecretBox;
use crate::domain::agent::{Agent, AgentSettings, LOCAL_HOST, NAME_MAX, one_line};
use crate::error::{CoreError, CoreResult};
use crate::messages::field as msg;
use crate::repo;
use crate::repo::agent_secrets::{Issue, NewClientAgent};

/// Droit de laisser des mots.
pub const SCOPE_WORDS: &str = "words";
/// Droit de lire le profil et les candidatures.
pub const SCOPE_PROFILE: &str = "profile";
/// Droit de proposer des recherches. La page d'accord le laisse coupé, même demandé.
pub const SCOPE_SEARCHES: &str = "searches";
/// Lire les recherches et leurs offres : ce que tout agent relié peut faire.
pub const SCOPE_OFFERS: &str = "offers";

/// La personne a une demi-heure pour répondre, le temps de se connecter à Hublot.
const REQUEST_LIFE: Duration = Duration::minutes(30);
/// Le code s'échange aussitôt : l'agent attend.
const CODE_LIFE: Duration = Duration::minutes(5);
/// Durée d'un accès, en secondes.
const ACCESS_SECONDS: i64 = 60 * 60;
/// Sans visite pendant trois mois, l'agent doit redemander l'accord.
const REFRESH_LIFE: Duration = Duration::days(90);
/// Un renouvellement déjà échangé est encore accepté pendant ce temps : la réponse a pu
/// se perdre, ou deux tâches du même agent le présenter ensemble.
const REFRESH_GRACE: Duration = Duration::seconds(60);
/// Au-delà, il est reconnu pendant une semaine : le présenter coupe l'accès.
const REFRESH_MEMORY: Duration = Duration::days(7);

/// Longueurs maximales : tout cela tient dans une adresse.
const CLIENT_ID_MAX: usize = 2_000;
const STATE_MAX: usize = 1_500;
const REDIRECT_MAX: usize = 500;
/// Adresses de retour lues dans une fiche publiée, et dans un enregistrement.
const PUBLISHED_REDIRECTS_MAX: usize = 50;
const REGISTERED_REDIRECTS_MAX: usize = 3;

/// Usages des signatures : l'une ne passe pas pour l'autre.
const SIGNED_CLIENT: &str = "hublot/agent-client/v1";
const SIGNED_REQUEST: &str = "hublot/agent-request/v1";

/// Refus, avec son code OAuth et son explication.
#[derive(Debug, thiserror::Error)]
pub enum OAuthError {
    #[error("{code}: {reason}")]
    Refused {
        code: &'static str,
        reason: &'static str,
    },
    #[error(transparent)]
    Core(#[from] CoreError),
}

impl From<sqlx::Error> for OAuthError {
    fn from(err: sqlx::Error) -> Self {
        Self::Core(err.into())
    }
}

fn refused<T>(code: &'static str, reason: &'static str) -> Result<T, OAuthError> {
    Err(OAuthError::Refused { code, reason })
}

/// Le programme qui demande l'accès, tel qu'il se présente.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Client {
    pub name: String,
    pub redirect_uris: Vec<String>,
}

/// Ce qu'un agent dit de lui, dans sa fiche ou en s'enregistrant. Le reste est ignoré :
/// Hublot traite tous les agents de la même façon.
#[derive(Debug, Deserialize)]
pub struct ClientMetadata {
    pub client_id: Option<String>,
    pub client_name: Option<String>,
    #[serde(default)]
    pub redirect_uris: Vec<String>,
}

impl ClientMetadata {
    fn check(self, max_redirects: usize) -> Result<Client, OAuthError> {
        let count = self.redirect_uris.len();
        if count == 0 || count > max_redirects {
            return refused("invalid_redirect_uri", "wrong number of redirect URIs");
        }
        if !self.redirect_uris.iter().all(|uri| redirect(uri).is_some()) {
            return refused(
                "invalid_redirect_uri",
                "redirect URIs must use HTTPS, or HTTP on the loopback interface",
            );
        }
        let name = one_line(self.client_name.as_deref().unwrap_or_default());
        let name: String = name.chars().take(NAME_MAX).collect();
        let name = match name.trim() {
            // Sans nom, l'agent porte celui du site où Hublot lui répondra.
            "" => host_of(&self.redirect_uris[0]),
            name => name.to_owned(),
        };
        Ok(Client {
            name,
            redirect_uris: self.redirect_uris,
        })
    }
}

/// Enregistre un agent qui ne publie pas de fiche (RFC 7591). Rien n'est écrit : son
/// identifiant contient ce qu'il a déclaré, signé. Les mêmes déclarations donnent
/// toujours le même identifiant.
pub fn register(
    secrets: &SecretBox,
    metadata: ClientMetadata,
) -> Result<(String, Client), OAuthError> {
    let client = metadata.check(REGISTERED_REDIRECTS_MAX)?;
    let id = secrets.sign(SIGNED_CLIENT, &to_json(&client)?);
    if id.len() > CLIENT_ID_MAX {
        return refused("invalid_client_metadata", "too long");
    }
    Ok((id, client))
}

/// Retrouve un agent d'après son identifiant : sa fiche, lue chez lui, ou ce qu'il a
/// déclaré en s'enregistrant.
pub async fn identify(
    secrets: &SecretBox,
    directory: &dyn ClientDirectory,
    client_id: &str,
) -> Result<Client, OAuthError> {
    if client_id.len() > CLIENT_ID_MAX {
        return refused("invalid_client", "client_id is too long");
    }
    if !client_id.contains("://") {
        return match secrets.read_signed(SIGNED_CLIENT, client_id) {
            Some(client) => from_json(&client),
            None => refused("invalid_client", "unknown client_id, register again"),
        };
    }
    let Some(address) = directory::address(client_id) else {
        return refused(
            "invalid_client",
            "client_id is not a valid HTTPS document URL",
        );
    };
    let document = match directory.read(address.as_str()).await {
        Ok(document) => document,
        Err(error) => {
            let host = address.host_str().unwrap_or_default();
            tracing::warn!(host, error, "agent identity not readable");
            return refused(
                "invalid_client",
                "the client metadata document is unreachable",
            );
        }
    };
    let Ok(metadata) = serde_json::from_str::<ClientMetadata>(&document) else {
        return refused("invalid_client", "the client metadata document is invalid");
    };
    // La fiche doit parler d'elle-même : recopiée ailleurs, elle ne vaut rien.
    if metadata.client_id.as_deref() != Some(client_id) {
        return refused("invalid_client", "client_id does not match its document");
    }
    metadata.check(PUBLISHED_REDIRECTS_MAX)
}

/// Paramètres de `GET /oauth/authorize`.
#[derive(Debug, Default, Deserialize)]
pub struct AuthorizeQuery {
    pub response_type: Option<String>,
    pub client_id: Option<String>,
    pub redirect_uri: Option<String>,
    pub state: Option<String>,
    pub scope: Option<String>,
    pub code_challenge: Option<String>,
    pub code_challenge_method: Option<String>,
    pub resource: Option<String>,
}

/// Demande d'accès vérifiée, qui attend la réponse de la personne.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AccessRequest {
    pub client_id: String,
    pub client_name: String,
    pub redirect_uri: String,
    pub state: Option<String>,
    pub code_challenge: String,
    /// Droits qu'il demande. La personne décide.
    pub wants_words: bool,
    pub wants_profile: bool,
    /// Secondes depuis 1970.
    pub expires_at: i64,
}

impl AccessRequest {
    /// Site où part la réponse : c'est lui, et non le nom, qui dit à qui on a affaire.
    pub fn host(&self) -> String {
        host_of(&self.redirect_uri)
    }

    fn answer(&self, site: &str, fields: &[(&str, &str)]) -> CoreResult<String> {
        redirect_with(&self.redirect_uri, self.state.as_deref(), site, fields)
    }
}

/// Demande refusée avant même la page d'accord.
#[derive(Debug)]
pub enum Rejection {
    /// L'adresse de retour n'est pas sûre : l'erreur s'affiche ici.
    Here(OAuthError),
    /// L'agent est connu : l'erreur lui est renvoyée, à cette adresse.
    Back(String),
}

impl<E: Into<OAuthError>> From<E> for Rejection {
    fn from(err: E) -> Self {
        Self::Here(err.into())
    }
}

/// Vérifie une demande d'accès, et la signe pour la page d'accord.
///
/// `site` : l'adresse de ce Hublot, qui est aussi le nom de son serveur OAuth.
pub async fn request_access(
    secrets: &SecretBox,
    directory: &dyn ClientDirectory,
    site: &str,
    query: AuthorizeQuery,
    now: OffsetDateTime,
) -> Result<String, Rejection> {
    let Some(client_id) = query.client_id.filter(|id| !id.is_empty()) else {
        return refused("invalid_request", "client_id is required").map_err(Rejection::Here);
    };
    let client = identify(secrets, directory, &client_id).await?;
    let known = |uri: &String| client.redirect_uris.iter().any(|r| same_redirect(r, uri));
    // Tant que l'adresse de retour n'est pas reconnue, rien n'y est envoyé : ce site
    // servirait sinon à en faire visiter d'autres.
    let Some(redirect_uri) = query.redirect_uri.filter(known) else {
        return refused("invalid_request", "unknown redirect_uri").map_err(Rejection::Here);
    };
    if query.state.as_ref().is_some_and(|s| s.len() > STATE_MAX) {
        return refused("invalid_request", "state is too long").map_err(Rejection::Here);
    }

    let state = query.state.as_deref();
    let back = |error: &str, reason: &str| -> Rejection {
        let fields = [("error", error), ("error_description", reason)];
        match redirect_with(&redirect_uri, state, site, &fields) {
            Ok(address) => Rejection::Back(address),
            Err(err) => err.into(),
        }
    };
    if query.response_type.as_deref() != Some("code") {
        return Err(back("unsupported_response_type", "only code is supported"));
    }
    let challenge = query.code_challenge.unwrap_or_default();
    if query.code_challenge_method.as_deref() != Some("S256") || !is_challenge(&challenge) {
        return Err(back("invalid_request", "PKCE with S256 is required"));
    }
    if !is_this_resource(query.resource.as_deref(), site) {
        return Err(back("invalid_target", "unknown resource"));
    }
    // Sans précision, l'agent demande tout : c'est la personne qui choisit.
    let wants = |right: &str| match query.scope.as_deref().map(str::trim) {
        None | Some("") => true,
        Some(scope) => scope.split(' ').any(|asked| asked == right),
    };
    let request = AccessRequest {
        wants_words: wants(SCOPE_WORDS),
        wants_profile: wants(SCOPE_PROFILE),
        client_name: client.name,
        state: query.state,
        code_challenge: challenge,
        expires_at: (now + REQUEST_LIFE).unix_timestamp(),
        client_id,
        redirect_uri,
    };
    Ok(secrets.sign(SIGNED_REQUEST, &to_json(&request)?))
}

/// Relit une demande signée. `422` si elle a expiré, ou si elle ne vient pas d'ici.
pub fn read_request(
    secrets: &SecretBox,
    signed: &str,
    now: OffsetDateTime,
) -> CoreResult<AccessRequest> {
    let request: Option<AccessRequest> = secrets
        .read_signed(SIGNED_REQUEST, signed)
        .and_then(|text| serde_json::from_str(&text).ok());
    request
        .filter(|request| request.expires_at > now.unix_timestamp())
        .ok_or_else(|| CoreError::field("request", msg::AGENT_REQUEST_EXPIRED))
}

/// La personne laisse entrer l'agent. Renvoie l'adresse où son navigateur retourne.
pub async fn accept(
    pool: &PgPool,
    site: &str,
    user_id: Uuid,
    request: &AccessRequest,
    settings: &AgentSettings,
    now: OffsetDateTime,
) -> CoreResult<String> {
    let code = auth::new_session_token();
    repo::agent_secrets::accept_client(
        pool,
        user_id,
        &NewClientAgent {
            client_id: &request.client_id,
            host: &request.host(),
            settings,
            code_hash: &code.hash,
            redirect_uri: &request.redirect_uri,
            code_challenge: &request.code_challenge,
            code_expires_at: now + CODE_LIFE,
        },
        now,
    )
    .await?;
    request.answer(site, &[("code", &code.value)])
}

/// La personne refuse. Renvoie l'adresse où son navigateur retourne.
pub fn refuse(site: &str, request: &AccessRequest) -> CoreResult<String> {
    request.answer(site, &[("error", "access_denied")])
}

/// Corps de `POST /oauth/token`.
#[derive(Debug, Default, Deserialize)]
pub struct TokenForm {
    pub grant_type: Option<String>,
    pub client_id: Option<String>,
    pub code: Option<String>,
    pub code_verifier: Option<String>,
    pub redirect_uri: Option<String>,
    pub refresh_token: Option<String>,
    pub resource: Option<String>,
}

/// Réponse de `POST /oauth/token`.
#[derive(Debug, Serialize)]
pub struct Tokens {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_in: i64,
    pub refresh_token: String,
    pub scope: String,
}

/// Échange un code, ou un renouvellement, contre une heure d'accès.
pub async fn exchange(
    pool: &PgPool,
    site: &str,
    form: TokenForm,
    now: OffsetDateTime,
) -> Result<Tokens, OAuthError> {
    if !is_this_resource(form.resource.as_deref(), site) {
        return refused("invalid_target", "unknown resource");
    }
    let Some(client_id) = form.client_id.as_deref().filter(|id| !id.is_empty()) else {
        return refused("invalid_client", "client_id is required");
    };
    match form.grant_type.as_deref() {
        Some("authorization_code") => exchange_code(pool, client_id, &form, now).await,
        Some("refresh_token") => renew(pool, client_id, &form, now).await,
        _ => refused(
            "unsupported_grant_type",
            "use authorization_code or refresh_token",
        ),
    }
}

async fn exchange_code(
    pool: &PgPool,
    client_id: &str,
    form: &TokenForm,
    now: OffsetDateTime,
) -> Result<Tokens, OAuthError> {
    let hash = auth::hash_session_token(form.code.as_deref().unwrap_or_default());
    let mut tx = pool.begin().await?;
    let Some(secret) = repo::agent_secrets::lock(&mut tx, &hash, "code", now).await? else {
        return refused("invalid_grant", "unknown or expired code");
    };
    if secret.used_at.is_some() {
        // Échangé deux fois : quelqu'un l'a lu en chemin. Tout ce qu'il a donné tombe.
        repo::agent_secrets::delete_grant(&mut tx, secret.grant_id).await?;
        tx.commit().await?;
        return refused("invalid_grant", "code already used");
    }
    let verifier = form.code_verifier.as_deref().unwrap_or_default();
    if secret.client_id != client_id
        || secret.redirect_uri.as_deref() != form.redirect_uri.as_deref()
        || secret.code_challenge.as_deref() != Some(challenge_of(verifier).as_str())
    {
        return refused("invalid_grant", "code issued for another request");
    }
    repo::agent_secrets::mark_used(&mut tx, &hash, now, None).await?;
    let tokens = issue(&mut tx, &secret.agent, secret.grant_id, now).await?;
    tx.commit().await?;
    Ok(tokens)
}

async fn renew(
    pool: &PgPool,
    client_id: &str,
    form: &TokenForm,
    now: OffsetDateTime,
) -> Result<Tokens, OAuthError> {
    let hash = auth::hash_session_token(form.refresh_token.as_deref().unwrap_or_default());
    let mut tx = pool.begin().await?;
    let Some(secret) = repo::agent_secrets::lock(&mut tx, &hash, "refresh", now).await? else {
        return refused("invalid_grant", "unknown or expired refresh token");
    };
    if secret.client_id != client_id {
        return refused("invalid_grant", "refresh token issued to another client");
    }
    match secret.used_at {
        None => {
            let forget_at = now + REFRESH_MEMORY;
            repo::agent_secrets::mark_used(&mut tx, &hash, now, Some(forget_at)).await?;
        }
        Some(used_at) if now - used_at <= REFRESH_GRACE => {}
        // Quelqu'un d'autre s'en est déjà servi : on ne sait pas lequel est le bon.
        Some(_) => {
            repo::agent_secrets::delete_grant(&mut tx, secret.grant_id).await?;
            tx.commit().await?;
            return refused("invalid_grant", "refresh token already used");
        }
    }
    let tokens = issue(&mut tx, &secret.agent, secret.grant_id, now).await?;
    tx.commit().await?;
    Ok(tokens)
}

/// Donne une heure d'accès, et de quoi en redemander.
async fn issue(
    connection: &mut sqlx::PgConnection,
    agent: &Agent,
    grant_id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<Tokens> {
    // Un agent qui revient toutes les heures laisserait sinon des milliers de lignes.
    repo::agent_secrets::forget_expired(connection, agent.id, now).await?;
    let (access, refresh) = (auth::new_session_token(), auth::new_session_token());
    let issues = [
        ("access", &access, now + Duration::seconds(ACCESS_SECONDS)),
        ("refresh", &refresh, now + REFRESH_LIFE),
    ];
    for (kind, token, expires_at) in issues {
        let issue = Issue {
            hash: &token.hash,
            agent_id: agent.id,
            grant_id,
            kind,
            expires_at,
        };
        repo::agent_secrets::insert(connection, &issue).await?;
    }
    Ok(Tokens {
        access_token: access.value,
        token_type: "Bearer",
        expires_in: ACCESS_SECONDS,
        refresh_token: refresh.value,
        scope: scope_of(agent),
    })
}

/// Droits d'un agent, écrits comme OAuth les attend.
pub fn scope_of(agent: &Agent) -> String {
    let mut scope = SCOPE_OFFERS.to_owned();
    for (given, right) in [
        (agent.can_write, SCOPE_WORDS),
        (agent.can_read_profile, SCOPE_PROFILE),
        (agent.can_propose_searches, SCOPE_SEARCHES),
    ] {
        if given {
            scope.push(' ');
            scope.push_str(right);
        }
    }
    scope
}

/// Adresse du serveur MCP de ce Hublot : la « ressource » que les jetons ouvrent.
pub fn resource(site: &str) -> String {
    format!("{site}/mcp")
}

/// Une autre ressource est refusée : un jeton d'ici n'ouvre rien ailleurs. Sans
/// ressource (agents d'avant 2025), c'est forcément celle-ci.
fn is_this_resource(asked: Option<&str>, site: &str) -> bool {
    asked.is_none_or(|asked| asked.trim_end_matches('/') == resource(site))
}

/// Adresse de retour acceptable : en HTTPS, ou en HTTP sur l'ordinateur de la personne.
fn redirect(uri: &str) -> Option<Url> {
    let url = Url::parse(uri).ok()?;
    let host = url.host_str()?;
    let safe = match url.scheme() {
        "https" => true,
        "http" => is_loopback(host),
        _ => false,
    };
    let plain = url.username().is_empty() && url.password().is_none() && url.fragment().is_none();
    (safe && plain && uri.len() <= REDIRECT_MAX).then_some(url)
}

fn is_loopback(host: &str) -> bool {
    matches!(host, "localhost" | "127.0.0.1" | "[::1]")
}

/// Vrai si l'adresse demandée est celle que l'agent a déclarée, à la lettre. Sur
/// l'ordinateur de la personne, le port change à chaque fois (RFC 8252).
fn same_redirect(declared: &str, asked: &str) -> bool {
    if declared == asked {
        return true;
    }
    let without_port = |uri: &str| {
        let mut url = redirect(uri).filter(|url| url.scheme() == "http")?;
        url.set_port(None).ok()?;
        Some(url)
    };
    without_port(declared).is_some_and(|url| Some(url) == without_port(asked))
}

/// Site d'une adresse de retour, à montrer à la personne.
fn host_of(redirect_uri: &str) -> String {
    let url = redirect(redirect_uri);
    match url.as_ref().and_then(Url::host_str) {
        Some(host) if is_loopback(host) => LOCAL_HOST.to_owned(),
        Some(host) => host.to_owned(),
        None => String::new(),
    }
}

/// Adresse de retour, avec la réponse. `iss` dit de quel serveur elle vient (RFC 9207).
fn redirect_with(
    redirect_uri: &str,
    state: Option<&str>,
    site: &str,
    fields: &[(&str, &str)],
) -> CoreResult<String> {
    let mut url = Url::parse(redirect_uri)
        .map_err(|err| CoreError::Internal(format!("redirect URI not readable: {err}")))?;
    {
        let mut query = url.query_pairs_mut();
        query.extend_pairs(fields);
        if let Some(state) = state {
            query.append_pair("state", state);
        }
        query.append_pair("iss", site);
    }
    Ok(url.into())
}

/// Empreinte PKCE d'un secret : SHA-256, en base64 URL. Un secret trop court ou trop
/// long n'en a pas.
fn challenge_of(verifier: &str) -> String {
    if !(43..=128).contains(&verifier.len()) {
        return String::new();
    }
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn is_challenge(text: &str) -> bool {
    URL_SAFE_NO_PAD
        .decode(text)
        .is_ok_and(|bytes| bytes.len() == 32)
}

fn to_json<T: Serialize>(value: &T) -> CoreResult<String> {
    serde_json::to_string(value).map_err(|err| CoreError::Internal(err.to_string()))
}

fn from_json(text: &str) -> Result<Client, OAuthError> {
    serde_json::from_str(text).map_err(|err| CoreError::Internal(err.to_string()).into())
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use async_trait::async_trait;

    use super::*;

    const SITE: &str = "https://hublot.example";
    const BACK: &str = "https://claude.ai/api/mcp/auth_callback";
    /// Exemple de la RFC 7636.
    const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

    struct Pages(HashMap<&'static str, String>);

    #[async_trait]
    impl ClientDirectory for Pages {
        async fn read(&self, address: &str) -> Result<String, String> {
            self.0.get(address).cloned().ok_or("absent".to_owned())
        }
    }

    fn pages() -> Pages {
        let page = |id: &str, redirect: &str| {
            format!(
                r#"{{"client_id":"{id}","client_name":"Claude","redirect_uris":["{redirect}"]}}"#
            )
        };
        Pages(HashMap::from([
            (
                "https://claude.ai/client.json",
                page("https://claude.ai/client.json", BACK),
            ),
            (
                "https://copy.example/client.json",
                page("https://claude.ai/client.json", "https://copy.example/back"),
            ),
            ("https://broken.example/client.json", "<html>".to_owned()),
        ]))
    }

    fn secrets() -> SecretBox {
        SecretBox::new(&[7; 32])
    }

    fn metadata(name: &str, redirects: &[&str]) -> ClientMetadata {
        ClientMetadata {
            client_id: None,
            client_name: Some(name.to_owned()),
            redirect_uris: redirects.iter().map(|uri| (*uri).to_owned()).collect(),
        }
    }

    fn code<T: std::fmt::Debug>(result: Result<T, OAuthError>) -> &'static str {
        match result.unwrap_err() {
            OAuthError::Refused { code, .. } => code,
            OAuthError::Core(err) => panic!("{err}"),
        }
    }

    /// Une façon d'abîmer une demande.
    type Change = fn(&mut AuthorizeQuery);

    fn now() -> OffsetDateTime {
        OffsetDateTime::from_unix_timestamp(1_798_000_000).unwrap()
    }

    fn query(client_id: &str) -> AuthorizeQuery {
        AuthorizeQuery {
            response_type: Some("code".to_owned()),
            client_id: Some(client_id.to_owned()),
            redirect_uri: Some(BACK.to_owned()),
            state: Some("a b&c".to_owned()),
            scope: Some("offers words offline_access".to_owned()),
            code_challenge: Some(CHALLENGE.to_owned()),
            code_challenge_method: Some("S256".to_owned()),
            resource: Some(format!("{SITE}/mcp")),
        }
    }

    #[test]
    fn a_registered_agent_is_found_again_without_a_database() {
        let (id, client) = register(&secrets(), metadata("Mon\nagent", &[BACK])).unwrap();
        assert_eq!(client.name, "Mon agent");
        let again = register(&secrets(), metadata("Mon agent", &[BACK]))
            .unwrap()
            .0;
        assert_eq!(id, again);
        let unnamed = register(&secrets(), metadata(" ", &[BACK])).unwrap().1;
        assert_eq!(unnamed.name, "claude.ai");
        let local = metadata("", &["http://127.0.0.1:3000/callback"]);
        assert_eq!(register(&secrets(), local).unwrap().1.name, "localhost");
    }

    #[test]
    fn only_safe_return_addresses_are_accepted() {
        for good in [
            BACK,
            "https://chatgpt.com/connector/oauth/abc?x=1",
            "http://localhost:8123/callback",
            "http://127.0.0.1/callback",
            "http://[::1]:9/callback",
        ] {
            assert!(redirect(good).is_some(), "{good}");
        }
        for wrong in [
            "http://example.com/callback",
            "http://localhost.example.com/callback",
            "javascript:alert(1)",
            "cursor://oauth/callback",
            "https://user:pass@example.com/",
            "https://example.com/#here",
            "/callback",
            "",
        ] {
            assert!(redirect(wrong).is_none(), "{wrong}");
        }
        let error = register(&secrets(), metadata("x", &["http://example.com/"]));
        assert_eq!(code(error), "invalid_redirect_uri");
        assert_eq!(
            code(register(&secrets(), metadata("x", &[]))),
            "invalid_redirect_uri"
        );
    }

    #[test]
    fn only_the_port_of_a_local_address_may_change() {
        let declared = "http://localhost/callback";
        assert!(same_redirect(declared, "http://localhost:51234/callback"));
        assert!(!same_redirect(declared, "http://localhost:51234/other"));
        assert!(!same_redirect(declared, "http://127.0.0.1:51234/callback"));
        assert!(!same_redirect(declared, "https://localhost:51234/callback"));
        assert!(same_redirect(BACK, BACK));
        assert!(!same_redirect(
            BACK,
            "https://claude.ai:8443/api/mcp/auth_callback"
        ));
        assert!(!same_redirect(
            BACK,
            "https://claude.ai/api/mcp/auth_callback/"
        ));
        assert!(!same_redirect(
            BACK,
            "https://claude.ai/api/mcp/auth_callback?x=1"
        ));
    }

    #[tokio::test]
    async fn a_published_identity_must_speak_about_itself() {
        let read = async |id: &str| identify(&secrets(), &pages(), id).await;
        let client = read("https://claude.ai/client.json").await.unwrap();
        assert_eq!(client.name, "Claude");
        for wrong in [
            "https://copy.example/client.json",
            "https://broken.example/client.json",
            "https://absent.example/client.json",
            "http://claude.ai/client.json",
            "invented",
        ] {
            assert_eq!(code(read(wrong).await), "invalid_client", "{wrong}");
        }
    }

    #[tokio::test]
    async fn a_request_travels_signed_until_the_person_answers() {
        let ask = async |query| request_access(&secrets(), &pages(), SITE, query, now()).await;
        let signed = ask(query("https://claude.ai/client.json")).await.unwrap();
        let request = read_request(&secrets(), &signed, now()).unwrap();
        assert_eq!(request.client_name, "Claude");
        assert_eq!(request.host(), "claude.ai");
        assert!(request.wants_words && !request.wants_profile);
        assert_eq!(
            refuse(SITE, &request).unwrap(),
            format!("{BACK}?error=access_denied&state=a+b%26c&iss=https%3A%2F%2Fhublot.example")
        );
        let late = now() + REQUEST_LIFE;
        assert!(read_request(&secrets(), &signed, late).is_err());
        assert!(read_request(&secrets(), &format!("x{signed}"), now()).is_err());
        // Un identifiant signé n'est pas une demande.
        let (id, _) = register(&secrets(), metadata("x", &[BACK])).unwrap();
        assert!(read_request(&secrets(), &id, now()).is_err());

        let everything = AuthorizeQuery {
            scope: None,
            ..query("https://claude.ai/client.json")
        };
        let signed = ask(everything).await.unwrap();
        let request = read_request(&secrets(), &signed, now()).unwrap();
        assert!(request.wants_words && request.wants_profile);
    }

    #[tokio::test]
    async fn a_wrong_request_goes_back_only_to_a_known_address() {
        let ask = async |change: Change| {
            let mut query = query("https://claude.ai/client.json");
            change(&mut query);
            request_access(&secrets(), &pages(), SITE, query, now())
                .await
                .unwrap_err()
        };
        let here: [Change; 5] = [
            |q| q.client_id = None,
            |q| q.client_id = Some("invented".to_owned()),
            |q| q.redirect_uri = None,
            |q| q.redirect_uri = Some("https://evil.example/".to_owned()),
            |q| q.state = Some("x".repeat(STATE_MAX + 1)),
        ];
        for change in here {
            assert!(matches!(ask(change).await, Rejection::Here(_)));
        }
        let back: [(&str, Change); 5] = [
            ("unsupported_response_type", |q| q.response_type = None),
            ("invalid_request", |q| q.code_challenge = None),
            ("invalid_request", |q| {
                q.code_challenge = Some("abc".to_owned())
            }),
            ("invalid_request", |q| {
                q.code_challenge_method = Some("plain".to_owned());
            }),
            ("invalid_target", |q| {
                q.resource = Some("https://other.example/mcp".to_owned());
            }),
        ];
        for (error, change) in back {
            let Rejection::Back(address) = ask(change).await else {
                panic!("{error} should go back to the agent");
            };
            assert!(
                address.starts_with(&format!("{BACK}?error={error}&")),
                "{address}"
            );
            assert!(address.contains("state=a+b%26c"));
        }
    }

    #[test]
    fn the_challenge_is_the_one_of_the_standard() {
        assert_eq!(challenge_of(VERIFIER), CHALLENGE);
        assert!(is_challenge(CHALLENGE));
        assert_eq!(challenge_of("short"), "");
        assert!(!is_challenge(""));
    }
}
