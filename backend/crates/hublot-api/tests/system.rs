//! Tests des routes système et du format d'erreur commun.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use sqlx::PgPool;

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn health_reports_database_ok(pool: PgPool) {
    let app = TestApp::new(pool);
    let response = app.client().get("/api/health").await;
    response.assert_status(StatusCode::OK);
    assert_eq!(
        response.json(),
        serde_json::json!({ "status": "ok", "database": "ok" })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn health_reports_database_down(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    pool.close().await;
    let response = app.client().get("/api/health").await;
    response.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.json()["database"], "down");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn config_exposes_demo_mode_and_interview_limits(pool: PgPool) {
    let app = TestApp::new(pool);
    let response = app.client().get("/api/config").await;
    response.assert_status(StatusCode::OK);
    let body = response.json();
    assert_eq!(body["app_name"], "Hublot");
    assert_eq!(body["version"], "0.1.0");
    assert_eq!(body["linkedin_enabled"], false);
    assert_eq!(body["ai"]["mock_mode"], true);
    assert_eq!(body["ai"]["hublot_key_available"], false);
    assert_eq!(body["ai"]["daily_quota"], 30);
    assert_eq!(body["interview"]["max_answer_seconds"], 180);
    assert_eq!(body["interview"]["max_audio_bytes"], 10_485_760);
    assert_eq!(body["interview"]["min_questions"], 3);
    assert_eq!(body["interview"]["max_questions"], 12);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn unknown_route_uses_the_contract_error_format(pool: PgPool) {
    let app = TestApp::new(pool);
    let response = app.client().get("/api/does-not-exist").await;
    response.assert_status(StatusCode::NOT_FOUND);
    let body = response.json();
    assert_eq!(body["error"]["code"], "NOT_FOUND");
    assert!(
        body["error"]["message"]
            .as_str()
            .is_some_and(|m| !m.is_empty())
    );
    assert!(body["error"]["details"].is_null());
}
