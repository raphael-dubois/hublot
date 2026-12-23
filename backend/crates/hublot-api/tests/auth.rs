//! Inscription, connexion, déconnexion et sessions.

mod common;

use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{TestApp, test_config};
use hublot_api::AppState;
use hublot_api::gate::Gate;
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn register_creates_account_and_session_cookie(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    let response = client
        .post(
            "/api/auth/register",
            json!({ "email": " Alex@Example.com ", "password": "correct horse battery", "display_name": "Alex Martin" }),
        )
        .await;
    response.assert_status(StatusCode::CREATED);

    let user = response.json();
    assert_eq!(user["email"], "alex@example.com");
    assert_eq!(user["display_name"], "Alex Martin");
    assert_eq!(user["avatar_url"], serde_json::Value::Null);
    assert_eq!(user["has_password"], true);
    assert_eq!(user["linkedin_connected"], false);
    assert_eq!(user["onboarding_completed"], false);
    assert!(user["created_at"].as_str().unwrap().ends_with('Z'));
    assert!(user.get("password_hash").is_none());

    let cookie = response.headers[header::SET_COOKIE].to_str().unwrap();
    assert!(cookie.starts_with("hublot_session="));
    assert!(cookie.contains("HttpOnly"));
    assert!(cookie.contains("SameSite=Lax"));
    assert!(cookie.contains("Path=/"));
    assert!(cookie.contains("Max-Age=2592000"));
    assert!(
        !cookie.contains("Secure"),
        "no Secure flag outside production"
    );

    let me = client.get("/api/auth/me").await;
    me.assert_status(StatusCode::OK);
    assert_eq!(me.json()["id"], user["id"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn register_rejects_duplicate_email_case_insensitively(pool: PgPool) {
    let app = TestApp::new(pool);
    app.client().register("alex@example.com").await;
    let response = app
        .client()
        .post(
            "/api/auth/register",
            json!({ "email": "ALEX@example.com", "password": "another password", "display_name": "Alex" }),
        )
        .await;
    response.assert_status(StatusCode::CONFLICT);
    assert_eq!(response.error_code(), "CONFLICT");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn register_reports_every_invalid_field(pool: PgPool) {
    let app = TestApp::new(pool);
    let response = app
        .client()
        .post(
            "/api/auth/register",
            json!({ "email": "nope", "password": "short", "display_name": "" }),
        )
        .await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let body = response.json();
    assert_eq!(body["error"]["code"], "VALIDATION_ERROR");
    let details = body["error"]["details"].as_object().unwrap();
    assert!(details.contains_key("email"));
    assert!(details.contains_key("password"));
    assert!(details.contains_key("display_name"));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn login_uses_the_same_error_for_unknown_email_and_wrong_password(pool: PgPool) {
    let app = TestApp::new(pool);
    app.client().register("alex@example.com").await;

    let wrong_password = app
        .client()
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": "not the password" }),
        )
        .await;
    let unknown_email = app
        .client()
        .post(
            "/api/auth/login",
            json!({ "email": "nobody@example.com", "password": "not the password" }),
        )
        .await;
    wrong_password.assert_status(StatusCode::UNAUTHORIZED);
    unknown_email.assert_status(StatusCode::UNAUTHORIZED);
    assert_eq!(wrong_password.json(), unknown_email.json());
    assert_eq!(wrong_password.error_code(), "UNAUTHENTICATED");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn login_then_logout_ends_the_session(pool: PgPool) {
    let app = TestApp::new(pool);
    app.client().register("alex@example.com").await;

    let client = app.client();
    let login = client
        .post(
            "/api/auth/login",
            json!({ "email": "ALEX@example.com", "password": "correct horse battery" }),
        )
        .await;
    login.assert_status(StatusCode::OK);
    assert_eq!(login.json()["email"], "alex@example.com");
    let token = client.session_token().expect("session cookie");

    client
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::OK);
    let logout = client.post_empty("/api/auth/logout").await;
    logout.assert_status(StatusCode::NO_CONTENT);
    assert!(
        logout.headers[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    assert!(client.session_token().is_none());

    // L'ancien jeton est révoqué côté serveur, même si on le renvoie.
    let replay = client
        .send(
            Request::get("/api/auth/me")
                .header(header::COOKIE, format!("hublot_session={token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    replay.assert_status(StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn protected_routes_require_a_session(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    for path in [
        "/api/auth/me",
        "/api/profile",
        "/api/applications",
        "/api/notes",
        "/api/dashboard",
    ] {
        let response = client.get(path).await;
        response.assert_status(StatusCode::UNAUTHORIZED);
        assert_eq!(response.error_code(), "UNAUTHENTICATED", "{path}");
    }
    client
        .post_empty("/api/auth/logout")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let forged = client
        .send(
            Request::get("/api/auth/me")
                .header(header::COOKIE, "hublot_session=forged-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    forged.assert_status(StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn oversized_body_is_rejected_with_contract_error(pool: PgPool) {
    let app = TestApp::new(pool);
    let huge = "x".repeat(2 * 1024 * 1024);
    let response = app
        .client()
        .post(
            "/api/auth/register",
            json!({ "email": "a@b.co", "password": huge, "display_name": "A" }),
        )
        .await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(response.error_code(), "PAYLOAD_TOO_LARGE");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_password_queue_answers_429_without_blocking_the_rest(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let signed_in = app.client();
    signed_in.register("alex@example.com").await;

    // Aucune place : comme si des calculs Argon2 occupaient toute la file.
    let mut state = AppState::new(pool.clone(), test_config(&[]));
    state.password_gate = Gate::new(0, Duration::from_millis(10));
    let busy = TestApp::from_state(state, pool.clone());

    let login = busy
        .client()
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": "correct horse battery" }),
        )
        .await;
    login.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(login.error_code(), "RATE_LIMITED");
    assert!(login.headers.get(header::SET_COOKIE).is_none());

    let register = busy
        .client()
        .post(
            "/api/auth/register",
            json!({ "email": "sam@example.com", "password": "correct horse battery", "display_name": "Sam" }),
        )
        .await;
    register.assert_status(StatusCode::TOO_MANY_REQUESTS);
    let accounts: i64 = sqlx::query_scalar("SELECT count(*) FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(accounts, 1, "nothing is created for a refused registration");

    // Les personnes déjà connectées continuent d'utiliser Hublot.
    let me = Request::get("/api/auth/me")
        .header(
            header::COOKIE,
            format!(
                "{}={}",
                common::SESSION_COOKIE,
                signed_in.session_token().unwrap()
            ),
        )
        .body(Body::empty())
        .unwrap();
    busy.client().send(me).await.assert_status(StatusCode::OK);
}
