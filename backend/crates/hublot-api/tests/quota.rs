//! Quota quotidien de la clé Hublot (`AI_DAILY_QUOTA`).
//!
//! On simule « une clé Hublot configurée » en injectant un fournisseur de
//! test à la place de Gemini : le quota s'applique alors comme en production,
//! sans aucun appel réseau.

mod common;

use std::sync::Arc;

use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
use hublot_core::ai::mock::MockProvider;
use serde_json::json;
use sqlx::PgPool;

async fn application(client: &Client) -> String {
    client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Développeur Rust" }),
        )
        .await
        .json()["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn hublot_key_is_limited_to_the_daily_quota(pool: PgPool) {
    let app = TestApp::with_ai(
        pool,
        test_config(&[("AI_DAILY_QUOTA", "2")]),
        Some(Arc::new(MockProvider)),
    );
    let client = app.client();
    client.register("alex@example.com").await;
    let id = application(&client).await;
    let analyze = format!("/api/applications/{id}/analyze");

    let settings = client.get("/api/ai/settings").await.json();
    assert_eq!(settings["mock_mode"], false);
    assert_eq!(settings["quota"]["limit"], 2);

    // Une note privée est refusée AVANT de consommer du quota.
    let note = client
        .post(
            "/api/notes",
            json!({ "title": "x", "content": "y", "is_private": true }),
        )
        .await
        .json();
    client
        .post_empty(&format!(
            "/api/notes/{}/extract-stories",
            note["id"].as_str().unwrap()
        ))
        .await
        .assert_status(StatusCode::FORBIDDEN);
    assert_eq!(
        client.get("/api/ai/settings").await.json()["quota"]["used"],
        0
    );

    client
        .post_empty(&analyze)
        .await
        .assert_status(StatusCode::OK);
    client
        .post_empty(&analyze)
        .await
        .assert_status(StatusCode::OK);
    let refused = client.post_empty(&analyze).await;
    refused.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(refused.error_code(), "AI_QUOTA_EXCEEDED");
    assert_eq!(
        client.get("/api/ai/settings").await.json()["quota"]["used"],
        2
    );

    // Le quota est par utilisateur : un autre compte n'est pas bloqué.
    let other = app.client();
    other.register("other@example.com").await;
    let other_id = application(&other).await;
    other
        .post_empty(&format!("/api/applications/{other_id}/analyze"))
        .await
        .assert_status(StatusCode::OK);

    // Avec sa propre clé, l'utilisateur n'a plus de quota.
    client
        .put(
            "/api/ai/settings",
            json!({ "provider": "own_key", "api_key": "AIzaSyOwnKey000000000000000000000000" }),
        )
        .await
        .assert_status(StatusCode::OK);
    client
        .post_empty(&analyze)
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn failed_ai_calls_are_refunded(pool: PgPool) {
    let app = TestApp::with_ai(
        pool,
        test_config(&[("AI_DAILY_QUOTA", "2")]),
        Some(Arc::new(FailingProvider)),
    );
    let client = app.client();
    client.register("alex@example.com").await;
    let id = application(&client).await;

    let response = client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await;
    response.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.error_code(), "AI_PROVIDER_ERROR");
    assert_eq!(
        client.get("/api/ai/settings").await.json()["quota"]["used"],
        0
    );
    assert!(
        client.get(&format!("/api/applications/{id}")).await.json()["match_analysis"].is_null()
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn own_key_without_stored_key_is_not_configured(pool: PgPool) {
    let app = TestApp::with_ai(pool.clone(), test_config(&[]), None);
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let id = application(&client).await;

    // État incohérent simulé : `own_key` sans clé (ex. clé effacée à la main).
    sqlx::query("INSERT INTO ai_settings (user_id, provider) VALUES ($1::uuid, 'own_key')")
        .bind(user["id"].as_str().unwrap())
        .execute(&pool)
        .await
        .unwrap();

    let response = client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await;
    response.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.error_code(), "AI_NOT_CONFIGURED");
}
