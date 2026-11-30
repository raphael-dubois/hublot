//! Connexion LinkedIn (OpenID Connect), avec un faux fournisseur : aucun
//! appel réseau. Le faux client renvoie comme `nonce` le `code` reçu : le test
//! passe donc le nonce émis par `/start` comme code pour simuler LinkedIn.

mod common;

use std::sync::Arc;

use async_trait::async_trait;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{Client, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_api::linkedin::{LinkedInError, LinkedInIdentity, OidcClient};
use serde_json::{Value, json};
use sqlx::PgPool;

const FRONTEND_DONE: &str = "http://localhost:5173/auth/linkedin/done";

/// Faux LinkedIn : identité fixe, nonce = code reçu.
struct FakeLinkedIn {
    sub: &'static str,
    email: &'static str,
    email_verified: bool,
}

#[async_trait]
impl OidcClient for FakeLinkedIn {
    async fn authenticate(&self, code: &str) -> Result<LinkedInIdentity, LinkedInError> {
        Ok(LinkedInIdentity {
            sub: self.sub.to_owned(),
            name: Some("Camille Dupont".to_owned()),
            picture: Some("https://media.licdn.com/camille.jpg".to_owned()),
            email: Some(self.email.to_owned()),
            email_verified: self.email_verified,
            nonce: Some(code.to_owned()),
        })
    }
}

fn app_with(pool: PgPool, fake: FakeLinkedIn) -> TestApp {
    let config = test_config(&[
        ("LINKEDIN_CLIENT_ID", "client-123"),
        ("LINKEDIN_CLIENT_SECRET", "secret-456"),
    ]);
    let state = AppState::new(pool.clone(), config).with_linkedin_client(Arc::new(fake));
    TestApp::from_state(state, pool)
}

fn camille(pool: PgPool) -> TestApp {
    app_with(
        pool,
        FakeLinkedIn {
            sub: "linkedin-sub-123",
            email: "camille@example.com",
            email_verified: true,
        },
    )
}

/// Paramètre d'une URL de redirection.
fn param(location: &str, name: &str) -> String {
    let query = location.split_once('?').unwrap().1;
    form_urlencoded::parse(query.as_bytes())
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned())
        .unwrap_or_default()
}

fn location(response: &TestResponse) -> String {
    response.headers[header::LOCATION]
        .to_str()
        .unwrap()
        .to_owned()
}

/// Valeur du cookie signé `hublot_oauth` posé par `/start`.
fn oauth_cookie(response: &TestResponse) -> String {
    response
        .headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find_map(|raw| raw.strip_prefix("hublot_oauth="))
        .map(|rest| rest.split(';').next().unwrap().to_owned())
        .expect("oauth cookie")
}

/// `/start` puis `/callback` ; `code` = `None` pour utiliser le bon nonce.
async fn sign_in(client: &Client, mode: &str, code: Option<&str>) -> TestResponse {
    let start = client
        .get(&format!("/api/auth/linkedin/start?mode={mode}"))
        .await;
    start.assert_status(StatusCode::FOUND);
    let target = location(&start);
    let state = param(&target, "state");
    let nonce = param(&target, "nonce");
    let code = code.map_or(nonce, str::to_owned);
    client
        .send(
            Request::get(format!(
                "/api/auth/linkedin/callback?code={code}&state={state}"
            ))
            .header(
                header::COOKIE,
                format!("hublot_oauth={}", oauth_cookie(&start)),
            )
            .body(Body::empty())
            .unwrap(),
        )
        .await
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn linkedin_routes_are_disabled_without_configuration(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    assert_eq!(
        client.get("/api/config").await.json()["linkedin_enabled"],
        false
    );
    for response in [
        client.get("/api/auth/linkedin/start?mode=login").await,
        client
            .get("/api/auth/linkedin/callback?code=x&state=y")
            .await,
        client.delete("/api/auth/linkedin").await,
    ] {
        response.assert_status(StatusCode::NOT_FOUND);
        assert_eq!(response.error_code(), "LINKEDIN_DISABLED");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn start_redirects_to_linkedin_with_state_and_nonce(pool: PgPool) {
    let app = camille(pool);
    let client = app.client();
    assert_eq!(
        client.get("/api/config").await.json()["linkedin_enabled"],
        true
    );

    let start = client.get("/api/auth/linkedin/start").await;
    start.assert_status(StatusCode::FOUND);
    let target = location(&start);
    assert!(target.starts_with("https://www.linkedin.com/oauth/v2/authorization?"));
    assert_eq!(param(&target, "response_type"), "code");
    assert_eq!(param(&target, "client_id"), "client-123");
    assert_eq!(param(&target, "scope"), "openid profile email");
    assert_eq!(
        param(&target, "redirect_uri"),
        "http://localhost:5173/api/auth/linkedin/callback"
    );
    assert_eq!(param(&target, "state").len(), 43);
    assert_eq!(param(&target, "nonce").len(), 43);
    assert!(!target.contains("secret-456"));

    let cookie = start
        .headers
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|v| v.to_str().unwrap())
        .find(|v| v.starts_with("hublot_oauth="))
        .unwrap()
        .to_owned();
    assert!(cookie.contains("HttpOnly"));
    assert!(cookie.contains("Path=/api/auth/linkedin"));
    assert!(cookie.contains("Max-Age=600"));
    // Le cookie est signé : il ne contient pas le state en clair seul.
    assert_ne!(oauth_cookie(&start), param(&target, "state"));

    // Lier un compte exige d'être connecté.
    client
        .get("/api/auth/linkedin/start?mode=link")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn login_creates_then_reuses_a_passwordless_account(pool: PgPool) {
    let app = camille(pool);
    let client = app.client();

    let done = sign_in(&client, "login", None).await;
    done.assert_status(StatusCode::FOUND);
    let target = location(&done);
    assert!(target.starts_with(FRONTEND_DONE));
    assert_eq!(param(&target, "status"), "success");
    assert_eq!(param(&target, "new_user"), "true");
    assert_eq!(param(&target, "mode"), "login");

    let me = client.get("/api/auth/me").await;
    me.assert_status(StatusCode::OK);
    let me = me.json();
    assert_eq!(me["email"], "camille@example.com");
    assert_eq!(me["display_name"], "Camille Dupont");
    assert_eq!(me["avatar_url"], "https://media.licdn.com/camille.jpg");
    assert_eq!(me["linkedin_connected"], true);
    assert_eq!(me["has_password"], false);
    // Le profil vide existe aussi pour un compte LinkedIn.
    client
        .get("/api/profile")
        .await
        .assert_status(StatusCode::OK);

    let again = app.client();
    let done = sign_in(&again, "login", None).await;
    assert_eq!(param(&location(&done), "new_user"), "false");
    assert_eq!(again.get("/api/auth/me").await.json()["id"], me["id"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn invalid_state_nonce_or_cancellation_are_reported(pool: PgPool) {
    let app = camille(pool);
    let client = app.client();

    // Mauvais nonce (rejeu) : refusé.
    let done = sign_in(&client, "login", Some("replayed-nonce")).await;
    assert_eq!(param(&location(&done), "status"), "error");
    assert_eq!(param(&location(&done), "code"), "LINKEDIN_STATE_INVALID");
    // Le cookie de tentative est effacé dans tous les cas.
    assert!(
        done.headers.get_all(header::SET_COOKIE).iter().any(|v| v
            .to_str()
            .unwrap()
            .starts_with("hublot_oauth=")
            && v.to_str().unwrap().contains("Max-Age=0"))
    );

    // Sans cookie de tentative : state invalide.
    let no_cookie = client
        .get("/api/auth/linkedin/callback?code=abc&state=forged")
        .await;
    no_cookie.assert_status(StatusCode::FOUND);
    assert_eq!(
        param(&location(&no_cookie), "code"),
        "LINKEDIN_STATE_INVALID"
    );

    // State modifié : refusé.
    let start = client.get("/api/auth/linkedin/start").await;
    let forged = client
        .send(
            Request::get("/api/auth/linkedin/callback?code=abc&state=forged")
                .header(
                    header::COOKIE,
                    format!("hublot_oauth={}", oauth_cookie(&start)),
                )
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    assert_eq!(param(&location(&forged), "code"), "LINKEDIN_STATE_INVALID");

    // L'utilisateur a refusé sur LinkedIn.
    let start = client.get("/api/auth/linkedin/start").await;
    let state = param(&location(&start), "state");
    let cancelled = client
        .send(
            Request::get(format!(
                "/api/auth/linkedin/callback?error=user_cancelled_login&state={state}"
            ))
            .header(
                header::COOKIE,
                format!("hublot_oauth={}", oauth_cookie(&start)),
            )
            .body(Body::empty())
            .unwrap(),
        )
        .await;
    assert_eq!(param(&location(&cancelled), "code"), "LINKEDIN_CANCELLED");
    client
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn verified_email_links_an_existing_account(pool: PgPool) {
    let app = camille(pool);
    let existing = app.client();
    let user = existing.register("camille@example.com").await;

    let client = app.client();
    let done = sign_in(&client, "login", None).await;
    assert_eq!(param(&location(&done), "new_user"), "false");
    let me = client.get("/api/auth/me").await.json();
    assert_eq!(me["id"], user["id"]);
    assert_eq!(me["linkedin_connected"], true);
    assert_eq!(me["has_password"], true);
    // Le nom déjà choisi est conservé, la photo manquante est reprise.
    assert_eq!(me["display_name"], "Alex Martin");
    assert_eq!(me["avatar_url"], "https://media.licdn.com/camille.jpg");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn unverified_email_never_takes_over_an_account(pool: PgPool) {
    let app = app_with(
        pool,
        FakeLinkedIn {
            sub: "linkedin-sub-999",
            email: "camille@example.com",
            email_verified: false,
        },
    );
    app.client().register("camille@example.com").await;
    let client = app.client();
    let done = sign_in(&client, "login", None).await;
    assert_eq!(param(&location(&done), "status"), "error");
    assert_eq!(param(&location(&done), "code"), "CONFLICT");
    client
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn link_mode_and_unlink_rules(pool: PgPool) {
    let app = camille(pool);

    // Alex (mot de passe) lie son compte LinkedIn depuis les paramètres.
    let alex = app.client();
    alex.register("alex@example.com").await;
    let done = sign_in(&alex, "link", None).await;
    let target = location(&done);
    assert_eq!(param(&target, "status"), "success");
    assert_eq!(param(&target, "mode"), "link");
    assert_eq!(param(&target, "new_user"), "false");
    let me: Value = alex.get("/api/auth/me").await.json();
    assert_eq!(me["linkedin_connected"], true);
    assert_eq!(me["email"], "alex@example.com");

    // Ce compte LinkedIn ne peut pas être lié à un second utilisateur.
    let bob = app.client();
    bob.register("bob@example.com").await;
    let done = sign_in(&bob, "link", None).await;
    assert_eq!(param(&location(&done), "code"), "LINKEDIN_ALREADY_LINKED");

    // Alex a un mot de passe : il peut délier.
    alex.delete("/api/auth/linkedin")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(
        alex.get("/api/auth/me").await.json()["linkedin_connected"],
        false
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn passwordless_account_must_set_a_password_before_unlinking(pool: PgPool) {
    let app = camille(pool);
    let client = app.client();
    sign_in(&client, "login", None).await;

    let refused = client.delete("/api/auth/linkedin").await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "CANNOT_UNLINK_ONLY_LOGIN");

    // Sans mot de passe actuel, on peut en définir un directement.
    client
        .post(
            "/api/auth/password",
            json!({ "current_password": null, "new_password": "my first password" }),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(
        client.get("/api/auth/me").await.json()["has_password"],
        true
    );
    client
        .delete("/api/auth/linkedin")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    app.client()
        .post(
            "/api/auth/login",
            json!({ "email": "camille@example.com", "password": "my first password" }),
        )
        .await
        .assert_status(StatusCode::OK);
}
