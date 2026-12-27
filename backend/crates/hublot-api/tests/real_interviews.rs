//! Entretiens réels déclarés : CRUD, recopie de l'entreprise, isolation.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn crud_with_defaults_and_company_copy(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    // Sans candidature : l'entreprise est obligatoire.
    let missing = client
        .post("/api/real-interviews", json!({ "kind": "hr" }))
        .await;
    missing.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = missing.json()["error"]["details"].clone();
    assert!(details["company"].is_string());
    assert!(details["date"].is_string());

    let standalone = client
        .post(
            "/api/real-interviews",
            json!({ "company": "Globex", "date": "2026-11-28", "kind": "technical" }),
        )
        .await;
    standalone.assert_status(StatusCode::CREATED);
    let standalone = standalone.json();
    assert_eq!(standalone["round_number"], 1);
    assert_eq!(standalone["outcome"], "pending");
    for key in [
        "application_id",
        "questions_asked",
        "went_well",
        "went_badly",
        "feeling",
    ] {
        assert_eq!(standalone[key], Value::Null, "{key}");
    }

    // Avec candidature : l'entreprise est recopiée si elle n'est pas fournie.
    let application = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev Rust" }),
        )
        .await
        .json();
    let linked = client
        .post(
            "/api/real-interviews",
            json!({
                "application_id": application["id"],
                "date": "2026-11-29",
                "round_number": 2,
                "kind": "manager",
                "questions_asked": "Parlez-moi de votre dernier projet.",
                "feeling": 4
            }),
        )
        .await;
    linked.assert_status(StatusCode::CREATED);
    let linked = linked.json();
    assert_eq!(linked["company"], "Acme");
    assert_eq!(linked["feeling"], 4);
    let id = linked["id"].as_str().unwrap();

    let patched = client
        .patch(
            &format!("/api/real-interviews/{id}"),
            json!({ "outcome": "next_round", "went_well": "Bon échange", "feeling": null }),
        )
        .await;
    patched.assert_status(StatusCode::OK);
    let patched = patched.json();
    assert_eq!(patched["outcome"], "next_round");
    assert_eq!(patched["went_well"], "Bon échange");
    assert_eq!(patched["feeling"], Value::Null);
    assert_eq!(patched["company"], "Acme");

    // Liste triée par date décroissante, filtrable par candidature.
    let all = client.get("/api/real-interviews").await.json();
    assert_eq!(all["total"], 2);
    assert_eq!(all["items"][0]["date"], "2026-11-29");
    let filtered = client
        .get(&format!(
            "/api/real-interviews?application_id={}",
            application["id"].as_str().unwrap()
        ))
        .await
        .json();
    assert_eq!(filtered["total"], 1);

    client
        .delete(&format!("/api/real-interviews/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .get(&format!("/api/real-interviews/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn validation_and_isolation(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = app.client();
    alice.register("alice@example.com").await;
    let bob = app.client();
    bob.register("bob@example.com").await;

    let invalid = alice
        .post(
            "/api/real-interviews",
            json!({ "company": "Acme", "date": "2026-11-28", "kind": "hr", "feeling": 6, "round_number": 0 }),
        )
        .await;
    invalid.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = invalid.json()["error"]["details"].clone();
    assert!(details["feeling"].is_string());
    assert!(details["round_number"].is_string());

    let application = alice
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    // Bob ne peut pas rattacher un entretien à la candidature d'Alice.
    let stolen = bob
        .post(
            "/api/real-interviews",
            json!({ "application_id": application["id"], "date": "2026-11-28", "kind": "hr" }),
        )
        .await;
    stolen.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(stolen.json()["error"]["details"]["application_id"].is_string());

    let interview = alice
        .post(
            "/api/real-interviews",
            json!({ "company": "Acme", "date": "2026-11-28", "kind": "hr" }),
        )
        .await
        .json();
    let path = format!("/api/real-interviews/{}", interview["id"].as_str().unwrap());
    bob.get(&path).await.assert_status(StatusCode::NOT_FOUND);
    bob.patch(&path, json!({ "outcome": "offer" }))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    bob.delete(&path).await.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(bob.get("/api/real-interviews").await.json()["total"], 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn dashboard_lists_upcoming_interviews(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let today = OffsetDateTime::now_utc().date();
    for days in [-3, 0, 2, 9, 4, 5, 6] {
        client
            .post(
                "/api/real-interviews",
                json!({ "company": format!("J{days}"), "date": (today + SignedDuration::days(days)).to_string(), "kind": "hr" }),
            )
            .await
            .assert_status(StatusCode::CREATED);
    }
    let dashboard = client.get("/api/dashboard").await.json();
    let upcoming: Vec<&str> = dashboard["upcoming_real_interviews"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["company"].as_str().unwrap())
        .collect();
    assert_eq!(upcoming, vec!["J0", "J2", "J4", "J5", "J6"]);
}
