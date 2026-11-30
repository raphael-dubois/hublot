//! Isolation : un utilisateur ne voit jamais les données d'un autre.
//! Toute tentative d'accès renvoie `404 NOT_FOUND` (jamais `403`).

mod common;

use axum::http::StatusCode;
use common::TestApp;
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn user_b_gets_404_on_every_resource_of_user_a(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = app.client();
    alice.register("alice@example.com").await;
    let bob = app.client();
    bob.register("bob@example.com").await;

    let application = alice
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    let note = alice
        .post(
            "/api/notes",
            json!({ "title": "Secret", "content": "Contenu d'Alice" }),
        )
        .await
        .json();

    let resources = [
        format!("/api/applications/{}", application["id"].as_str().unwrap()),
        format!("/api/notes/{}", note["id"].as_str().unwrap()),
    ];
    for path in &resources {
        let read = bob.get(path).await;
        read.assert_status(StatusCode::NOT_FOUND);
        assert_eq!(read.error_code(), "NOT_FOUND");
        bob.patch(path, json!({ "title": "pwned", "company": "pwned" }))
            .await
            .assert_status(StatusCode::NOT_FOUND);
        bob.delete(path).await.assert_status(StatusCode::NOT_FOUND);
    }

    // Les listes de Bob sont vides…
    assert_eq!(bob.get("/api/applications").await.json()["total"], 0);
    assert_eq!(bob.get("/api/notes").await.json()["total"], 0);
    assert_eq!(
        bob.get("/api/dashboard").await.json()["applications_by_status"]["wishlist"],
        0
    );

    // … et les données d'Alice sont intactes.
    for path in &resources {
        alice.get(path).await.assert_status(StatusCode::OK);
    }
    assert_eq!(alice.get(&resources[0]).await.json()["company"], "Acme");
}
