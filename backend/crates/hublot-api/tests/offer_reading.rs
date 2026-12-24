//! Coller une annonce : ce que Hublot y lit, sans rien enregistrer, et les
//! candidatures qui semblent viser la même.

mod common;

use std::sync::Arc;

use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
use serde_json::{Value, json};
use sqlx::PgPool;

const EXTRACT: &str = "/api/applications/extract";

const OFFER: &str = "Développeur backend Rust (H/F)\n\nEntreprise : Acme SAS\nLieu : Lyon\n\
                     Contrat : CDI\nSalaire : 38-42 k€\n\nDeux jours de télétravail par semaine.";

async fn signed_in(app: &TestApp, email: &str) -> Client {
    let client = app.client();
    client.register(email).await;
    client
}

async fn add(client: &Client, body: Value) -> Value {
    let created = client.post("/api/applications", body).await;
    created.assert_status(StatusCode::CREATED);
    created.json()
}

/// Entreprise et poste des candidatures semblables, dans l'ordre de la réponse.
async fn similar(client: &Client, query: &str) -> Vec<(String, String)> {
    let response = client
        .get(&format!("/api/applications/similar?{query}"))
        .await;
    response.assert_status(StatusCode::OK);
    let body = response.json();
    let items = body["items"].as_array().unwrap();
    assert_eq!(body["total"], items.len());
    let text = |item: &Value, key: &str| item[key].as_str().unwrap().to_owned();
    items
        .iter()
        .map(|item| (text(item, "company"), text(item, "job_title")))
        .collect()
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
    visitor
        .get("/api/applications/similar?company=Acme")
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

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_similar_application_is_returned_as_a_summary(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = signed_in(&app, "alex@example.com").await;
    let saved = add(
        &client,
        json!({
            "company": "Acme", "job_title": "Développeur backend Rust", "contract_type": "cdi",
            "source": "linkedin", "offer_url": "https://jobs.example.com/42", "offer_text": OFFER,
            "location": "Lyon", "remote_policy": "hybrid", "salary": "38-42 k€", "status": "applied",
            "applied_at": "2026-11-20", "follow_up_at": "2026-11-27", "notes": "Relancer"
        }),
    )
    .await;
    let path = format!("/api/applications/{}", saved["id"].as_str().unwrap());
    let analyzed = client.post_empty(&format!("{path}/analyze")).await.json();

    let found = client
        .get("/api/applications/similar?company=ACME%20SAS&job_title=D%C3%A9veloppeuse%20back-end")
        .await;
    found.assert_status(StatusCode::OK);
    // Exactement les champs d'`ApplicationSummary` : ni textes longs, ni adresse.
    assert_eq!(
        found.json(),
        json!({
            "items": [{
                "id": saved["id"], "company": "Acme", "job_title": "Développeur backend Rust",
                "contract_type": "cdi", "source": "linkedin", "location": "Lyon",
                "remote_policy": "hybrid", "salary": "38-42 k€", "status": "applied",
                "applied_at": "2026-11-20", "follow_up_at": "2026-11-27",
                "score": analyzed["match_analysis"]["score"], "has_offer_text": true,
                "analysis_todo": false, "created_at": saved["created_at"],
                "updated_at": saved["updated_at"]
            }],
            "total": 1
        })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn similar_means_same_address_or_same_company_and_close_title(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = signed_in(&app, "alex@example.com").await;
    let job = |company: &str, title: &str| (company.to_owned(), title.to_owned());
    for (company, title, url) in [
        ("Acme", "Développeur mobile", "https://acme.example/jobs/7"),
        ("Acme", "Développeur backend", "https://acme.example/jobs/8"),
        (
            "Boréal",
            "Développeur backend",
            "https://boreal.example/jobs",
        ),
    ] {
        add(
            &client,
            json!({ "company": company, "job_title": title, "offer_url": url }),
        )
        .await;
    }

    let backend = "company=Acme&job_title=D%C3%A9veloppeur%20backend%20Rust";
    assert_eq!(
        similar(&client, backend).await,
        [job("Acme", "Développeur backend")]
    );
    let address = "offer_url=https%3A%2F%2Facme.example%2Fjobs%2F7%2F%3Futm_source%3Dmail";
    assert_eq!(
        similar(&client, address).await,
        [job("Acme", "Développeur mobile")]
    );
    assert_eq!(
        similar(&client, &format!("{backend}&{address}")).await,
        [
            job("Acme", "Développeur backend"),
            job("Acme", "Développeur mobile")
        ],
        "the most recent first"
    );
    // Une entreprise ou un poste seul ne suffit pas.
    for query in [
        "",
        "company=Acme",
        "job_title=D%C3%A9veloppeur%20backend",
        "offer_url=https",
    ] {
        assert!(similar(&client, query).await.is_empty(), "{query}");
    }

    // Les candidatures d'une autre personne restent invisibles.
    let other = signed_in(&app, "other@example.com").await;
    assert!(similar(&other, backend).await.is_empty());
    assert!(similar(&other, address).await.is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn at_most_five_similar_applications_are_returned(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = signed_in(&app, "alex@example.com").await;
    for city in ["Lyon", "Paris", "Nantes", "Lille", "Brest", "Tours"] {
        let title = format!("Développeur backend - {city}");
        add(&client, json!({ "company": "Acme", "job_title": title })).await;
    }
    let found = similar(&client, "company=Acme&job_title=D%C3%A9veloppeur%20backend").await;
    assert_eq!(found.len(), 5);
    assert_eq!(found[0].1, "Développeur backend - Tours");
}
