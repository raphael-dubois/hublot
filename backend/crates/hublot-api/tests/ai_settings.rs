//! Réglages IA : clé Hublot, clé personnelle chiffrée, IA locale refusée.

mod common;

use axum::http::StatusCode;
use common::{TestApp, test_config};
use serde_json::{Value, json};
use sqlx::PgPool;

const VALID_KEY: &str = "AIzaSyTestKeyForHublot0000000000001234";

fn app(pool: PgPool) -> TestApp {
    TestApp::with_ai(pool, test_config(&[]), None)
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn defaults_to_the_hublot_key_in_demo_mode(pool: PgPool) {
    let app = app(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let settings = client.get("/api/ai/settings").await;
    settings.assert_status(StatusCode::OK);
    let settings = settings.json();
    assert_eq!(settings["provider"], "hublot");
    assert_eq!(settings["has_own_key"], false);
    assert_eq!(settings["key_last4"], Value::Null);
    assert_eq!(settings["local_available"], false);
    assert_eq!(settings["mock_mode"], true);
    assert_eq!(settings["quota"]["used"], 0);
    assert_eq!(settings["quota"]["limit"], 30);
    assert!(
        settings["quota"]["resets_at"]
            .as_str()
            .unwrap()
            .ends_with("T00:00:00Z")
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn own_key_is_tested_encrypted_and_never_returned(pool: PgPool) {
    let app = app(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;

    let response = client
        .put(
            "/api/ai/settings",
            json!({ "provider": "own_key", "api_key": format!("  {VALID_KEY}  ") }),
        )
        .await;
    response.assert_status(StatusCode::OK);
    let body = String::from_utf8(response.body.to_vec()).unwrap();
    assert!(!body.contains(VALID_KEY), "the key must never be returned");
    let settings = response.json();
    assert_eq!(settings["provider"], "own_key");
    assert_eq!(settings["has_own_key"], true);
    assert_eq!(settings["key_last4"], "1234");
    assert_eq!(settings["mock_mode"], false);
    assert_eq!(settings["quota"], Value::Null);

    // En base : seulement du texte chiffré, jamais la clé en clair.
    let (nonce, ciphertext): (Vec<u8>, Vec<u8>) =
        sqlx::query_as("SELECT api_key_nonce, api_key_ciphertext FROM ai_settings")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(nonce.len(), 12);
    assert!(
        !ciphertext
            .windows(10)
            .any(|w| VALID_KEY.as_bytes().windows(10).any(|k| k == w))
    );

    // Retour à la clé Hublot : la clé personnelle reste enregistrée…
    let back = client
        .put("/api/ai/settings", json!({ "provider": "hublot" }))
        .await
        .json();
    assert_eq!(back["provider"], "hublot");
    assert_eq!(back["has_own_key"], true);
    // … et on peut la réactiver sans la ressaisir.
    let again = client
        .put("/api/ai/settings", json!({ "provider": "own_key" }))
        .await;
    again.assert_status(StatusCode::OK);
    assert_eq!(again.json()["provider"], "own_key");

    // Suppression : clé oubliée, retour à la clé Hublot.
    let deleted = client.delete("/api/ai/settings/key").await;
    deleted.assert_status(StatusCode::OK);
    let deleted = deleted.json();
    assert_eq!(deleted["provider"], "hublot");
    assert_eq!(deleted["has_own_key"], false);
    assert_eq!(deleted["key_last4"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn invalid_missing_or_local_choices_are_refused(pool: PgPool) {
    let app = app(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let rejected = client
        .put(
            "/api/ai/settings",
            json!({ "provider": "own_key", "api_key": "sk-not-a-gemini-key-000000000" }),
        )
        .await;
    rejected.assert_status(StatusCode::BAD_REQUEST);
    assert_eq!(rejected.error_code(), "AI_KEY_INVALID");
    assert_eq!(
        client.get("/api/ai/settings").await.json()["has_own_key"],
        false
    );

    let missing = client
        .put("/api/ai/settings", json!({ "provider": "own_key" }))
        .await;
    missing.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(missing.json()["error"]["details"]["api_key"].is_string());

    let local = client
        .put("/api/ai/settings", json!({ "provider": "local" }))
        .await;
    local.assert_status(StatusCode::BAD_REQUEST);
    assert_eq!(local.error_code(), "LOCAL_AI_DESKTOP_ONLY");

    let no_provider = client.put("/api/ai/settings", json!({})).await;
    no_provider.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(no_provider.json()["error"]["details"]["provider"].is_string());
}
