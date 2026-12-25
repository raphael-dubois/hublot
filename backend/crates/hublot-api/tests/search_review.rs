//! Bilan de la recherche : ce qui est compté, et la forme de la réponse. Les
//! règles ont leurs tests dans `hublot-core`, `domain/search_review.rs`.

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn review(client: &Client) -> Value {
    let response = client.get("/api/stats/search").await;
    response.assert_status(StatusCode::OK);
    response.json()
}

/// Ajoute des candidatures identiques et renvoie leurs identifiants.
async fn add(client: &Client, count: usize, status: &str, source: Value) -> Vec<String> {
    let mut ids = Vec::new();
    for _ in 0..count {
        let created = client
            .post(
                "/api/applications",
                json!({ "company": "Acme", "job_title": "Dev", "status": status,
                        "source": source, "contract_type": "cdi" }),
            )
            .await;
        created.assert_status(StatusCode::CREATED);
        ids.push(created.json()["id"].as_str().unwrap().to_owned());
    }
    ids
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_account_without_applications_has_an_empty_review(pool: PgPool) {
    let app = TestApp::new(pool);
    app.client()
        .get("/api/stats/search")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let client = app.client();
    client.register("alex@example.com").await;
    // Mise de côté, elle n'est pas envoyée.
    add(&client, 1, "wishlist", json!("linkedin")).await;
    assert_eq!(
        review(&client).await,
        json!({ "sent": 0, "waiting": 0, "interviews": 0, "offers": 0, "rejected": 0,
                "interview_rate": null, "by_source": [], "by_contract_type": [],
                "by_score": [], "best": null })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_review_counts_interviews_by_group(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let other = app.client();
    other.register("bob@example.com").await;
    add(&other, 5, "offer", json!("indeed")).await;

    add(&client, 8, "applied", json!("linkedin")).await;
    add(&client, 1, "rejected", json!("indeed")).await;
    add(&client, 1, "applied", Value::Null).await;
    add(&client, 1, "accepted", json!("referral")).await;
    add(&client, 1, "interview", json!("referral")).await;
    let waiting = add(&client, 2, "applied", json!("referral")).await;
    // Un entretien déclaré suffit, même si le statut n'a pas suivi.
    client
        .post(
            "/api/real-interviews",
            json!({ "application_id": waiting[0], "date": "2026-12-01", "kind": "hr" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    sqlx::query("UPDATE applications SET match_analysis = '{\"score\": 82}' WHERE id = $1::uuid")
        .bind(&waiting[0])
        .execute(&app.pool)
        .await
        .unwrap();

    assert_eq!(
        review(&client).await,
        json!({
            "sent": 14, "waiting": 10, "interviews": 3, "offers": 1, "rejected": 1,
            "interview_rate": 21,
            "by_source": [
                { "key": "referral", "sent": 4, "interviews": 3, "rate": 75 },
                { "key": "linkedin", "sent": 8, "interviews": 0, "rate": 0 },
                { "key": "indeed", "sent": 1, "interviews": 0, "rate": null },
                { "key": "none", "sent": 1, "interviews": 0, "rate": null },
            ],
            "by_contract_type": [ { "key": "cdi", "sent": 14, "interviews": 3, "rate": 21 } ],
            "by_score": [
                { "key": "high", "sent": 1, "interviews": 1, "rate": null },
                { "key": "none", "sent": 13, "interviews": 2, "rate": 15 },
            ],
            "best": { "dimension": "source", "key": "referral" }
        })
    );
}
