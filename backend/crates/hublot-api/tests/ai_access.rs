//! Accès à l'IA : Hublot n'héberge pas d'IA, chacun utilise sa propre clé
//! Gemini. Sans clé, une action IA renvoie `409 AI_NOT_CONFIGURED`, sauf en
//! mode démo (`AI_DEMO_MODE`, développement et tests uniquement) où les
//! réponses sont simulées.

mod common;

use std::sync::Arc;

use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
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
async fn without_a_key_ai_actions_ask_for_one(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    let client = app.client();
    client.register("alex@example.com").await;
    let id = application(&client).await;
    let analyze = format!("/api/applications/{id}/analyze");

    let settings = client.get("/api/ai/settings").await.json();
    assert_eq!(settings["provider"], "own_key");
    assert_eq!(settings["has_own_key"], false);
    assert_eq!(settings["mock_mode"], false);

    let refused = client.post_empty(&analyze).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    let message = refused.json()["error"]["message"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(message.contains("clé Gemini"), "{message}");

    let interview = client
        .post("/api/mock-interviews", json!({ "kind": "hr" }))
        .await;
    interview.assert_status(StatusCode::CONFLICT);
    assert_eq!(interview.error_code(), "AI_NOT_CONFIGURED");

    // Une note privée reste refusée avant tout appel à l'IA.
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

    // Avec sa clé, la même action fonctionne.
    client.add_gemini_key().await;
    client
        .post_empty(&analyze)
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn demo_mode_simulates_answers_only_without_a_key(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[]));
    let client = app.client();
    client.register("alex@example.com").await;
    let id = application(&client).await;

    assert_eq!(
        client.get("/api/ai/settings").await.json()["mock_mode"],
        true
    );
    client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await
        .assert_status(StatusCode::OK);

    let settings = client.add_gemini_key().await;
    assert_eq!(settings["mock_mode"], false);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_google_outage_is_reported_without_saving_anything(pool: PgPool) {
    let app = TestApp::with_key_provider(pool, test_config(&[]), Arc::new(FailingProvider));
    let client = app.client();
    client.register("alex@example.com").await;
    client.add_gemini_key().await;
    let id = application(&client).await;

    let response = client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await;
    response.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.error_code(), "AI_PROVIDER_ERROR");
    assert!(
        client.get(&format!("/api/applications/{id}")).await.json()["match_analysis"].is_null()
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_quota_table_and_the_hublot_provider_are_gone(pool: PgPool) {
    let app = TestApp::with_ai(pool.clone(), test_config(&[]));
    let client = app.client();
    let user = client.register("alex@example.com").await;

    let table: Option<String> = sqlx::query_scalar("SELECT to_regclass('ai_usage')::text")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(table, None);

    // La base refuse l'ancien fournisseur, même écrit à la main.
    let refused =
        sqlx::query("INSERT INTO ai_settings (user_id, provider) VALUES ($1::uuid, 'hublot')")
            .bind(user["id"].as_str().unwrap())
            .execute(&pool)
            .await;
    assert!(refused.is_err());
}
