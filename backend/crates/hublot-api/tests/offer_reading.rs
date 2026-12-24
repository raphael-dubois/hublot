//! Coller une annonce : ce que Hublot y lit, sans rien enregistrer.

mod common;

use std::sync::Arc;

use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
use serde_json::json;
use sqlx::PgPool;

const EXTRACT: &str = "/api/applications/extract";

const OFFER: &str = "Développeur backend Rust (H/F)\n\nEntreprise : Acme SAS\nLieu : Lyon\n\
                     Contrat : CDI\nSalaire : 38-42 k€\n\nDeux jours de télétravail par semaine.";

async fn signed_in(app: &TestApp, email: &str) -> Client {
    let client = app.client();
    client.register(email).await;
    client
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_pasted_offer_is_read_without_saving_anything(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = signed_in(&app, "alex@example.com").await;

    let read = client.post(EXTRACT, json!({ "text": OFFER })).await;
    read.assert_status(StatusCode::OK);
    assert_eq!(
        read.json(),
        json!({
            "company": "Acme SAS", "job_title": "Développeur backend Rust", "contract_type": "cdi",
            "location": "Lyon", "remote_policy": "hybrid", "salary": "38-42 k€"
        })
    );

    // Ce que l'annonce ne dit pas vaut `null`, jamais absent.
    let short = client
        .post(EXTRACT, json!({ "text": "Bonne ambiance." }))
        .await;
    short.assert_status(StatusCode::OK);
    assert_eq!(
        short.json(),
        json!({
            "company": null, "job_title": null, "contract_type": null,
            "location": null, "remote_policy": null, "salary": null
        })
    );
    assert_eq!(client.get("/api/applications").await.json()["total"], 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_invalid_text_is_refused_before_any_ai_call(pool: PgPool) {
    // L'IA est en panne : toute demande qui l'atteint répond 503, pas 422.
    let app = TestApp::with_key_provider(pool, test_config(&[]), Arc::new(FailingProvider));
    let client = signed_in(&app, "alex@example.com").await;
    client.add_gemini_key().await;

    for body in [
        json!({}),
        json!({ "text": " \n " }),
        json!({ "text": 42 }),
        json!({ "text": "a".repeat(50_001) }),
    ] {
        let refused = client.post(EXTRACT, body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"]["text"].is_string());
    }

    let outage = client
        .post(EXTRACT, json!({ "text": "a".repeat(50_000) }))
        .await;
    outage.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(outage.error_code(), "AI_PROVIDER_ERROR");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn reading_an_offer_needs_a_session_and_a_key(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    let visitor = app.client();
    visitor
        .post(EXTRACT, json!({ "text": OFFER }))
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    let client = signed_in(&app, "alex@example.com").await;
    let refused = client.post(EXTRACT, json!({ "text": OFFER })).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");

    client.add_gemini_key().await;
    client
        .post(EXTRACT, json!({ "text": OFFER }))
        .await
        .assert_status(StatusCode::OK);
}
