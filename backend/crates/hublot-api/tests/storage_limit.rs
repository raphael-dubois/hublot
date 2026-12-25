//! Limite de texte enregistré par compte (`hublot_core::repo::storage`).

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp, TestResponse};
use hublot_core::repo::storage::{self, MAX_ACCOUNT_BYTES};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

/// Compte rempli à `free` octets de la limite, avec de longues notes écrites
/// directement en base.
async fn almost_full_account(app: &TestApp, email: &str, free: i64) -> (Client, Uuid) {
    let client = app.client();
    let user = client.register(email).await;
    let user_id: Uuid = user["id"].as_str().unwrap().parse().unwrap();
    // Des notes de 50 000 octets (titre et forfait par ligne compris), puis le reste.
    let target = MAX_ACCOUNT_BYTES - free;
    for (size, count) in [(50_000, target / 50_000), (target % 50_000, 1)] {
        sqlx::query(
            "INSERT INTO notes (id, user_id, title, content) \
             SELECT gen_random_uuid(), $1, 'n', repeat('a', $2::int) FROM generate_series(1, $3)",
        )
        .bind(user_id)
        .bind(size - 513)
        .bind(count)
        .execute(&app.pool)
        .await
        .unwrap();
    }
    let used = storage::used_bytes(&app.pool, user_id).await.unwrap();
    assert_eq!(MAX_ACCOUNT_BYTES - used, free);
    (client, user_id)
}

async fn add_note(client: &Client, length: usize) -> TestResponse {
    client
        .post(
            "/api/notes",
            json!({ "title": "Note", "content": "b".repeat(length) }),
        )
        .await
}

#[track_caller]
fn assert_full(response: &TestResponse) {
    response.assert_status(StatusCode::CONFLICT);
    assert_eq!(response.error_code(), "CONFLICT");
    let message = response.json()["error"]["message"].to_string();
    assert!(message.contains("Votre compte est plein"), "{message}");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_account_refuses_new_text_until_something_is_deleted(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, user_id) = almost_full_account(&app, "alex@example.com", 5_000).await;
    let before = storage::used_bytes(&app.pool, user_id).await.unwrap();

    let long = "c".repeat(6_000);
    assert_full(&add_note(&client, 6_000).await);
    assert_full(
        &client
            .post(
                "/api/applications",
                json!({ "company": "Acme", "job_title": "Dev", "offer_text": long }),
            )
            .await,
    );
    assert_full(
        &client
            .post(
                "/api/stories",
                json!({ "title": "S", "situation": "s", "task": "t", "action": "a".repeat(5_000), "result": "r" }),
            )
            .await,
    );
    assert_full(
        &client
            .post(
                "/api/real-interviews",
                json!({ "company": "Acme", "date": "2026-12-01", "kind": "hr", "went_well": "w".repeat(5_000) }),
            )
            .await,
    );
    let after = storage::used_bytes(&app.pool, user_id).await.unwrap();
    assert_eq!(after, before, "a refused write leaves nothing behind");

    // Un autre compte n'est pas concerné.
    let other = app.client();
    other.register("sam@example.com").await;
    add_note(&other, 6_000)
        .await
        .assert_status(StatusCode::CREATED);

    // Supprimer une note libère sa place.
    let notes = client.get("/api/notes?limit=1").await.json();
    let id = notes["items"][0]["id"].as_str().unwrap();
    client
        .delete(&format!("/api/notes/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    add_note(&client, 6_000)
        .await
        .assert_status(StatusCode::CREATED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_account_can_still_edit_without_growing(pool: PgPool) {
    let app = TestApp::new(pool);
    // Déjà au-dessus de la limite (par exemple, elle a été abaissée depuis).
    let (client, _) = almost_full_account(&app, "alex@example.com", -2_000).await;
    let notes = client.get("/api/notes?limit=1").await.json();
    let path = format!("/api/notes/{}", notes["items"][0]["id"].as_str().unwrap());
    let content = notes["items"][0]["content"].as_str().unwrap().to_owned();

    assert_full(
        &client
            .patch(&path, json!({ "content": format!("{content}!") }))
            .await,
    );
    client
        .patch(&path, json!({ "kind": "work_journal" }))
        .await
        .assert_status(StatusCode::OK);
    client
        .patch(&path, json!({ "content": "court" }))
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn requests_sent_together_cannot_share_the_same_free_space(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, user_id) = almost_full_account(&app, "alex@example.com", 15_000).await;

    // Chaque note tient seule dans la place libre, mais pas deux.
    let (a, b, c, d) = tokio::join!(
        add_note(&client, 10_000),
        add_note(&client, 10_000),
        add_note(&client, 10_000),
        add_note(&client, 10_000),
    );
    let accepted = [a, b, c, d]
        .iter()
        .filter(|response| response.status == StatusCode::CREATED)
        .count();
    assert_eq!(accepted, 1);
    let used = storage::used_bytes(&app.pool, user_id).await.unwrap();
    assert!(used <= MAX_ACCOUNT_BYTES);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_account_stops_before_calling_the_ai(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, _) = almost_full_account(&app, "alex@example.com", 0).await;

    assert_full(
        &client
            .post(
                "/api/mock-interviews",
                json!({ "kind": "hr", "question_count": 3 }),
            )
            .await,
    );
    assert_full(
        &client
            .post("/api/assistant/messages", json!({ "text": "Bonjour" }))
            .await,
    );
    let notes = client.get("/api/notes?limit=1").await.json();
    let id = notes["items"][0]["id"].as_str().unwrap();
    assert_full(
        &client
            .post_empty(&format!("/api/notes/{id}/extract-stories"))
            .await,
    );
    client
        .put("/api/profile", json!({ "skills": ["Rust"] }))
        .await
        .assert_status(StatusCode::OK);
    assert_full(&client.post_empty("/api/skills/rust/plan").await);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn every_kind_of_content_counts(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let user_id: Uuid = user["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(storage::used_bytes(&app.pool, user_id).await.unwrap(), 0);

    let text = "é".repeat(1_000); // 2 000 octets en UTF-8
    let requests = [
        ("/api/notes", json!({ "title": "N", "content": text })),
        (
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev", "notes": text }),
        ),
        (
            "/api/stories",
            json!({ "title": "S", "situation": text, "task": "t", "action": "a", "result": "r" }),
        ),
        (
            "/api/real-interviews",
            json!({ "company": "Acme", "date": "2026-12-01", "kind": "hr", "went_badly": text }),
        ),
        ("/api/assistant/messages", json!({ "text": text })),
    ];
    let mut used = 0;
    for (path, body) in requests {
        let response = client.post(path, body).await;
        assert!(response.status.is_success(), "{path}: {response:?}");
        let now = storage::used_bytes(&app.pool, user_id).await.unwrap();
        assert!(
            now >= used + 2_000 + 512,
            "{path} is not counted: {used} -> {now}"
        );
        used = now;
    }

    let mut sizes = Vec::new();
    for focus_skills in [json!([]), json!(["é".repeat(80)])] {
        let interview = client
            .post(
                "/api/mock-interviews",
                json!({ "kind": "hr", "question_count": 3, "focus_skills": focus_skills }),
            )
            .await;
        interview.assert_status(StatusCode::CREATED);
        let now = storage::used_bytes(&app.pool, user_id).await.unwrap();
        sizes.push(now - used);
        used = now;
    }
    // Une ligne pour la simulation, une pour sa première question.
    assert!(sizes[0] > 2 * 512, "interviews are not counted");
    assert_eq!(sizes[1], sizes[0] + 160, "targeted skills are not counted");
}
