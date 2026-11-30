//! Progression : courbe des scores, moyennes par critère et tendance.

mod common;

use axum::http::StatusCode;
use common::{Client, FormPart, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;

/// Fait une simulation RH de 3 questions avec la même réponse, puis la termine.
async fn complete_interview(client: &Client, answer: &str) -> i64 {
    let started = client
        .post(
            "/api/mock-interviews",
            json!({ "kind": "hr", "question_count": 3 }),
        )
        .await
        .json();
    let id = started["interview"]["id"].as_str().unwrap().to_owned();
    for index in 0..3 {
        client
            .post_multipart(
                &format!("/api/mock-interviews/{id}/answer"),
                &[
                    FormPart::Text("index", &index.to_string()),
                    FormPart::Text("text", answer),
                ],
            )
            .await
            .assert_status(StatusCode::OK);
    }
    client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .json()["evaluation"]["overall_score"]
        .as_i64()
        .unwrap()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn progress_is_empty_without_completed_interviews(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let response = client.get("/api/stats/progress").await;
    response.assert_status(StatusCode::OK);
    assert_eq!(
        response.json(),
        json!({ "interviews": [], "criteria_averages": [], "trend": null })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn progress_tracks_scores_criteria_and_trend(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    // Réponses de plus en plus développées : les scores montent.
    let short = "Oui.";
    let long = "Par exemple, dans mon dernier projet j'ai migré 3 services vers Rust, ce qui a réduit les incidents de 40 % en six mois tout en formant deux collègues à la revue de code et aux tests automatisés.";
    let mut scores = Vec::new();
    for answer in [short, short, long, long] {
        scores.push(complete_interview(&client, answer).await);
    }

    let progress = client.get("/api/stats/progress").await.json();
    let interviews = progress["interviews"].as_array().unwrap();
    assert_eq!(interviews.len(), 4);
    let listed: Vec<i64> = interviews
        .iter()
        .map(|i| i["overall_score"].as_i64().unwrap())
        .collect();
    assert_eq!(listed, scores, "oldest first");
    assert!(interviews.iter().all(|i| i["kind"] == "hr"));

    let averages = progress["criteria_averages"].as_array().unwrap();
    assert_eq!(averages.len(), 5);
    assert_eq!(averages[0]["key"], "structure");
    assert_eq!(averages[0]["label"], "Structure (méthode STAR)");
    assert!(averages.iter().all(|a| a["average"].is_i64()));

    // Tendance : moyenne des 3 derniers moins celle du précédent.
    let expected = (scores[1..].iter().sum::<i64>() as f64 / 3.0 - scores[0] as f64).round() as i64;
    assert_eq!(progress["trend"], Value::from(expected));
    assert!(expected > 0);
}
