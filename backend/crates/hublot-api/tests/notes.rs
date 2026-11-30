//! CRUD et filtres du journal de bord.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use serde_json::{Value, json};
use sqlx::PgPool;

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn full_crud_cycle_with_defaults(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let created = client
        .post(
            "/api/notes",
            json!({ "title": "Migration de la base clients", "content": "Passage à PostgreSQL 17", "tags": ["postgres", " Postgres ", "migration"] }),
        )
        .await;
    created.assert_status(StatusCode::CREATED);
    let note = created.json();
    assert_eq!(note["kind"], "general");
    assert_eq!(note["is_private"], false);
    assert_eq!(note["application_id"], Value::Null);
    assert_eq!(note["stories_extracted_at"], Value::Null);
    assert_eq!(note["tags"], json!(["postgres", "migration"]));
    let id = note["id"].as_str().unwrap().to_owned();

    let patched = client
        .patch(
            &format!("/api/notes/{id}"),
            json!({ "kind": "work_journal", "is_private": true, "tags": [] }),
        )
        .await;
    patched.assert_status(StatusCode::OK);
    let patched = patched.json();
    assert_eq!(patched["kind"], "work_journal");
    assert_eq!(patched["is_private"], true);
    assert_eq!(patched["tags"], json!([]));
    assert_eq!(patched["title"], "Migration de la base clients");

    assert_eq!(
        client.get(&format!("/api/notes/{id}")).await.json(),
        patched
    );

    client
        .delete(&format!("/api/notes/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .get(&format!("/api/notes/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn create_requires_title_and_content(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let response = client
        .post("/api/notes", json!({ "kind": "general" }))
        .await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = response.json()["error"]["details"].clone();
    assert!(details["title"].is_string());
    assert!(details["content"].is_string());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn list_filters_and_orders_by_last_update(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let application = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    let application_id = application["id"].as_str().unwrap();

    let first = client
        .post(
            "/api/notes",
            json!({ "title": "Sprint 12", "content": "Optimisation des requêtes SQL", "kind": "work_journal" }),
        )
        .await
        .json();
    client
        .post(
            "/api/notes",
            json!({ "title": "Questions Acme", "content": "Culture d'équipe ?", "kind": "interview_prep", "application_id": application_id }),
        )
        .await
        .assert_status(StatusCode::CREATED);

    // Modifier la première la fait remonter en tête.
    client
        .patch(
            &format!("/api/notes/{}", first["id"].as_str().unwrap()),
            json!({ "content": "Optimisation des requêtes SQL (x3 plus rapide)" }),
        )
        .await
        .assert_status(StatusCode::OK);

    let all = client.get("/api/notes").await.json();
    assert_eq!(all["total"], 2);
    assert_eq!(all["items"][0]["title"], "Sprint 12");

    let journal = client.get("/api/notes?kind=work_journal").await.json();
    assert_eq!(journal["total"], 1);

    let linked = client
        .get(&format!("/api/notes?application_id={application_id}"))
        .await
        .json();
    assert_eq!(linked["total"], 1);
    assert_eq!(linked["items"][0]["title"], "Questions Acme");

    let search = client.get("/api/notes?q=sql").await.json();
    assert_eq!(search["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn cannot_link_a_note_to_someone_elses_application(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = app.client();
    alice.register("alice@example.com").await;
    let bob = app.client();
    bob.register("bob@example.com").await;

    let alice_application = alice
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    let response = bob
        .post(
            "/api/notes",
            json!({ "title": "x", "content": "y", "application_id": alice_application["id"] }),
        )
        .await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(response.json()["error"]["details"]["application_id"].is_string());
}
