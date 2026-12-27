//! Tableau de bord.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn dashboard_counts_statuses_follow_ups_and_weekly_notes(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let today = OffsetDateTime::now_utc().date();
    let yesterday = (today - SignedDuration::days(1)).to_string();
    let next_week = (today + SignedDuration::days(7)).to_string();

    for body in [
        json!({ "company": "Due", "job_title": "Dev", "status": "applied", "follow_up_at": yesterday }),
        json!({ "company": "Today", "job_title": "Dev", "status": "applied", "follow_up_at": today.to_string() }),
        json!({ "company": "Later", "job_title": "Dev", "status": "applied", "follow_up_at": next_week }),
        json!({ "company": "Interviewing", "job_title": "Dev", "status": "interview", "follow_up_at": yesterday }),
        json!({ "company": "Wish", "job_title": "Dev" }),
    ] {
        client
            .post("/api/applications", body)
            .await
            .assert_status(StatusCode::CREATED);
    }
    client
        .post(
            "/api/notes",
            json!({ "title": "Note", "content": "Cette semaine" }),
        )
        .await
        .assert_status(StatusCode::CREATED);

    let response = client.get("/api/dashboard").await;
    response.assert_status(StatusCode::OK);
    let dashboard = response.json();

    assert_eq!(
        dashboard["applications_by_status"],
        json!({ "wishlist": 1, "applied": 3, "interview": 1, "offer": 0, "rejected": 0, "accepted": 0 })
    );
    let due: Vec<&str> = dashboard["follow_ups_due"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["company"].as_str().unwrap())
        .collect();
    assert_eq!(due, vec!["Due", "Today"]);
    assert_eq!(dashboard["notes_this_week"], 1);
    assert_eq!(dashboard["stories_count"], 0);
    assert_eq!(dashboard["upcoming_real_interviews"], json!([]));
    assert_eq!(dashboard["last_mock_interview"], Value::Null);
}
