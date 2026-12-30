//! Profil, compte et onboarding.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use serde_json::{Value, json};
use sqlx::PgPool;

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn empty_profile_exists_after_registration(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let response = client.get("/api/profile").await;
    response.assert_status(StatusCode::OK);
    let profile = response.json();
    assert_eq!(profile["situation"], "job_seeking");
    assert_eq!(profile["contract_types"], json!([]));
    assert_eq!(profile["skills"], json!([]));
    assert_eq!(profile["experiences"], json!([]));
    assert_eq!(profile["education"], json!([]));
    assert_eq!(profile["interview_language"], "fr");
    for key in [
        "target_role",
        "experience_level",
        "location",
        "summary",
        "current_job",
    ] {
        assert_eq!(profile[key], Value::Null, "{key} must be present and null");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn put_profile_replaces_everything(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let full = json!({
        "situation": "employed",
        "contract_types": ["cdi", "apprenticeship", "cdi"],
        "target_role": "Développeur backend",
        "experience_level": "junior",
        "location": "Lyon",
        "skills": ["Rust", "PostgreSQL", "rust", " Docker "],
        "experiences": [
            { "title": "Développeur stagiaire", "company": "Acme", "start_date": "2025-03", "end_date": "2025-08", "description": "API REST en Rust" }
        ],
        "education": [
            { "degree": "Master 2 Informatique", "school": "Université X", "start_year": 2024, "year": 2026 },
            { "degree": "Baccalauréat", "year": 2021 }
        ],
        "summary": "Passionné de systèmes distribués.",
        "current_job": { "title": "Développeur", "company": "Acme", "since": "2025-09" },
        "interview_language": "en"
    });
    let response = client.put("/api/profile", full).await;
    response.assert_status(StatusCode::OK);
    let profile = response.json();
    assert_eq!(profile["situation"], "employed");
    assert_eq!(profile["contract_types"], json!(["cdi", "apprenticeship"]));
    assert_eq!(profile["skills"], json!(["Rust", "PostgreSQL", "Docker"]));
    assert_eq!(profile["experiences"][0]["start_date"], "2025-03");
    assert_eq!(profile["education"][0]["start_year"], 2024);
    assert_eq!(profile["education"][0]["year"], 2026);
    assert_eq!(profile["education"][1]["start_year"], Value::Null);
    assert_eq!(profile["education"][1]["year"], 2021);
    assert_eq!(profile["current_job"]["since"], "2025-09");
    assert_eq!(profile["interview_language"], "en");

    // Remplacement complet : un champ absent revient à sa valeur par défaut.
    let response = client
        .put("/api/profile", json!({ "situation": "student" }))
        .await;
    response.assert_status(StatusCode::OK);
    let profile = response.json();
    assert_eq!(profile["situation"], "student");
    assert_eq!(profile["skills"], json!([]));
    assert_eq!(profile["current_job"], Value::Null);
    assert_eq!(client.get("/api/profile").await.json(), profile);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn put_profile_validates_enums_and_months(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let bad_enum = client
        .put("/api/profile", json!({ "situation": "astronaut" }))
        .await;
    bad_enum.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(bad_enum.json()["error"]["details"]["situation"].is_string());

    let bad_month = client
        .put(
            "/api/profile",
            json!({ "experiences": [{ "title": "Dev", "company": "Acme", "start_date": "03/2025" }] }),
        )
        .await;
    bad_month.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(bad_month.json()["error"]["details"]["experiences"].is_string());

    let reversed = client
        .put(
            "/api/profile",
            json!({ "education": [{ "degree": "Licence", "start_year": 2024, "year": 2021 }] }),
        )
        .await;
    reversed.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(reversed.json()["error"]["details"]["education"].is_string());
}

/// Les formations enregistrées avant l'année de début n'ont que celle de fin :
/// elles se relisent et s'enregistrent sans rien perdre.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn studies_saved_before_the_start_year_are_kept(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    sqlx::query("UPDATE profiles SET education = $1")
        .bind(json!([{ "degree": "Master", "school": "Université X", "year": 2020 }]))
        .execute(&pool)
        .await
        .unwrap();

    let profile = client.get("/api/profile").await.json();
    let kept = json!([
        { "degree": "Master", "school": "Université X", "start_year": null, "year": 2020 }
    ]);
    assert_eq!(profile["education"], kept);
    let saved = client.put("/api/profile", profile).await;
    saved.assert_status(StatusCode::OK);
    assert_eq!(saved.json()["education"], kept);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn account_and_onboarding_update_the_user(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let renamed = client
        .patch("/api/account", json!({ "display_name": "  Alexandra  " }))
        .await;
    renamed.assert_status(StatusCode::OK);
    assert_eq!(renamed.json()["display_name"], "Alexandra");

    let unchanged = client.patch("/api/account", json!({})).await;
    unchanged.assert_status(StatusCode::OK);
    assert_eq!(unchanged.json()["display_name"], "Alexandra");

    client
        .patch("/api/account", json!({ "display_name": "" }))
        .await
        .assert_status(StatusCode::UNPROCESSABLE_ENTITY);

    let done = client.post_empty("/api/onboarding/complete").await;
    done.assert_status(StatusCode::OK);
    assert_eq!(done.json()["onboarding_completed"], true);
    assert_eq!(
        client.get("/api/auth/me").await.json()["onboarding_completed"],
        true
    );
}
