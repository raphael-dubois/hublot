//! Réglages IA : clé Gemini personnelle chiffrée, IA locale refusée.

mod common;

use axum::http::StatusCode;
use common::{TEST_GEMINI_KEY as VALID_KEY, TestApp, test_config};
use serde_json::{Value, json};
use sqlx::PgPool;

fn app(pool: PgPool) -> TestApp {
    TestApp::with_ai(pool, test_config(&[]))
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn defaults_to_no_key_with_simulated_answers_in_demo_mode(pool: PgPool) {
    let app = app(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let settings = client.get("/api/ai/settings").await;
    settings.assert_status(StatusCode::OK);
    let settings = settings.json();
    assert_eq!(settings["provider"], "own_key");
    assert_eq!(settings["has_own_key"], false);
    assert_eq!(settings["key_last4"], Value::Null);
    assert_eq!(settings["local_available"], false);
    assert_eq!(settings["mock_mode"], true);
    assert!(settings.get("quota").is_none(), "no quota any more");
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

    // L'ancien fournisseur « IA Hublot » n'existe plus.
    client
        .put("/api/ai/settings", json!({ "provider": "hublot" }))
        .await
        .assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    // Choisir `own_key` sans ressaisir la clé garde celle qui est enregistrée.
    let again = client
        .put("/api/ai/settings", json!({ "provider": "own_key" }))
        .await;
    again.assert_status(StatusCode::OK);
    assert_eq!(again.json()["key_last4"], "1234");

    // Suppression : clé oubliée, l'IA attend une nouvelle clé.
    let deleted = client.delete("/api/ai/settings/key").await;
    deleted.assert_status(StatusCode::OK);
    let deleted = deleted.json();
    assert_eq!(deleted["provider"], "own_key");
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

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn automatic_ai_is_on_by_default_and_can_be_turned_off(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[]));
    let client = app.client();
    client.register("alex@example.com").await;
    let settings = client.get("/api/ai/settings").await.json();
    assert_eq!(settings["auto_analysis"], true);

    let off = client
        .patch("/api/ai/settings", json!({ "auto_analysis": false }))
        .await;
    off.assert_status(StatusCode::OK);
    assert_eq!(off.json()["auto_analysis"], false);
    // Le choix survit à l'ajout puis au retrait d'une clé.
    assert_eq!(client.add_gemini_key().await["auto_analysis"], false);
    let removed = client.delete("/api/ai/settings/key").await.json();
    assert_eq!(removed["auto_analysis"], false);

    client
        .patch("/api/ai/settings", json!({ "auto_analysis": "oui" }))
        .await
        .assert_status(StatusCode::UNPROCESSABLE_ENTITY);
}
