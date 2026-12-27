//! Priorités du jour : les données lues en base et la forme des réponses. Les
//! règles ont leurs tests dans `hublot-core`, `domain/priority.rs`.

mod common;

use axum::http::StatusCode;
use common::{Client, FormPart, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};

/// Date située à `days` jours d'aujourd'hui (négatif : dans le passé).
fn day(days: i64) -> String {
    (OffsetDateTime::now_utc().date() + SignedDuration::days(days)).to_string()
}

/// Personne en recherche, au profil rempli.
async fn setup(app: &TestApp, email: &str) -> Client {
    let client = app.client();
    client.register(email).await;
    client
        .put("/api/profile", json!({ "skills": ["Rust"] }))
        .await
        .assert_status(StatusCode::OK);
    client
}

async fn priorities(client: &Client) -> Vec<Value> {
    let response = client.get("/api/priorities").await;
    response.assert_status(StatusCode::OK);
    response.json()["items"].as_array().unwrap().clone()
}

/// Crée un élément et renvoie son identifiant.
async fn create(client: &Client, path: &str, body: Value) -> String {
    let response = client.post(path, body).await;
    response.assert_status(StatusCode::CREATED);
    response.json()["id"].as_str().unwrap().to_owned()
}

/// Candidature mise de côté il y a cinq jours, avec une annonce analysée. La
/// simulation du temps et du score passe par la base : l'API ne le permet pas.
async fn saved_offer(app: &TestApp, client: &Client, company: &str, score: i32, skills: &[&str]) {
    let id = create(
        client,
        "/api/applications",
        json!({ "company": company, "job_title": "Développeuse" }),
    )
    .await;
    let skills: Vec<Value> = skills
        .iter()
        .map(|name| {
            json!({ "key": name.to_lowercase(), "name": name, "importance": "required",
                    "covered": false })
        })
        .collect();
    sqlx::query(
        "UPDATE applications SET created_at = now() - interval '5 days', match_analysis = $2 \
         WHERE id = $1::uuid",
    )
    .bind(id)
    .bind(
        json!({ "score": score, "summary": "", "strengths": [], "gaps": [],
                  "likely_questions": [], "advice": [], "skills": skills,
                  "analyzed_at": "2026-12-01T00:00:00Z" }),
    )
    .execute(&app.pool)
    .await
    .unwrap();
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_new_account_is_asked_for_its_skills_only_when_looking_for_a_job(pool: PgPool) {
    let app = TestApp::new(pool);
    app.client()
        .get("/api/priorities")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let client = app.client();
    client.register("alex@example.com").await;
    assert_eq!(
        priorities(&client).await,
        [
            json!({ "kind": "profile", "application": null, "real_interview": null,
                 "skill": null, "date": null, "new_offers": null })
        ]
    );

    client
        .put("/api/profile", json!({ "situation": "employed" }))
        .await
        .assert_status(StatusCode::OK);
    assert!(priorities(&client).await.is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn dated_actions_have_the_contract_shape(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app, "alex@example.com").await;
    assert_eq!(
        client.get("/api/priorities").await.json(),
        json!({ "items": [] })
    );

    let acme = create(
        &client,
        "/api/applications",
        json!({ "company": "Acme", "job_title": "Dev Rust", "status": "interview" }),
    )
    .await;
    let boreal = create(
        &client,
        "/api/applications",
        json!({ "company": "Boréal", "job_title": "Dev Go", "status": "applied",
                "follow_up_at": day(-2) }),
    )
    .await;
    let past = create(
        &client,
        "/api/real-interviews",
        json!({ "application_id": acme, "date": day(-1), "kind": "hr" }),
    )
    .await;
    // Déclaré sans candidature : il se prépare, mais n'a pas de fiche où remercier.
    let next = create(
        &client,
        "/api/real-interviews",
        json!({ "company": "Cap Nord", "date": day(4), "kind": "technical", "round_number": 2 }),
    )
    .await;
    create(
        &client,
        "/api/real-interviews",
        json!({ "company": "Dune", "date": day(-1), "kind": "hr" }),
    )
    .await;

    let acme = json!({ "id": acme, "company": "Acme", "job_title": "Dev Rust" });
    assert_eq!(
        priorities(&client).await,
        [
            json!({
                "kind": "interview_prep", "application": null, "skill": null, "date": day(4),
                "new_offers": null,
                "real_interview": { "id": next, "company": "Cap Nord", "kind": "technical",
                                    "round_number": 2 }
            }),
            json!({
                "kind": "thank_you", "application": acme, "skill": null, "date": day(-1),
                "new_offers": null,
                "real_interview": { "id": past, "company": "Acme", "kind": "hr",
                                    "round_number": 1 }
            }),
            json!({
                "kind": "follow_up", "real_interview": null, "skill": null, "date": day(-2),
                "new_offers": null,
                "application": { "id": boreal, "company": "Boréal", "job_title": "Dev Go" }
            }),
        ]
    );

    // Chaque geste retire son action : une réponse reçue, une relance reportée.
    client
        .patch(
            &format!("/api/real-interviews/{past}"),
            json!({ "outcome": "next_round" }),
        )
        .await
        .assert_status(StatusCode::OK);
    client
        .patch(
            &format!("/api/applications/{boreal}"),
            json!({ "follow_up_at": day(7) }),
        )
        .await
        .assert_status(StatusCode::OK);
    let left = priorities(&client).await;
    assert_eq!(left.len(), 1, "{left:?}");
    assert_eq!(left[0]["kind"], "interview_prep");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_message_already_written_is_not_asked_again(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app, "alex@example.com").await;
    let met = create(
        &client,
        "/api/applications",
        json!({ "company": "Acme", "job_title": "Dev", "status": "interview" }),
    )
    .await;
    create(
        &client,
        "/api/real-interviews",
        json!({ "application_id": met, "date": day(-1), "kind": "hr" }),
    )
    .await;
    let silent = create(
        &client,
        "/api/applications",
        json!({ "company": "Boréal", "job_title": "Dev", "status": "applied",
                "follow_up_at": day(-1) }),
    )
    .await;
    let kinds = |items: Vec<Value>| -> Vec<Value> {
        items.into_iter().map(|item| item["kind"].clone()).collect()
    };
    assert_eq!(kinds(priorities(&client).await), ["thank_you", "follow_up"]);

    // Une lettre pour la même candidature ne remplace pas le remerciement.
    let write = async |id: &str, kind: &str| {
        let path = format!("/api/applications/{id}/messages");
        create(&client, &path, json!({ "kind": kind })).await
    };
    write(&met, "cover_letter").await;
    let thanks = write(&met, "thank_you").await;
    assert_eq!(kinds(priorities(&client).await), ["follow_up"]);
    write(&silent, "follow_up").await;
    assert!(priorities(&client).await.is_empty());

    client
        .delete(&format!("/api/messages/{thanks}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(kinds(priorities(&client).await), ["thank_you"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_finished_simulation_for_the_same_offer_is_enough(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app, "alex@example.com").await;
    let mut applications = Vec::new();
    for company in ["Acme", "Boréal"] {
        let id = create(
            &client,
            "/api/applications",
            json!({ "company": company, "job_title": "Dev", "status": "interview" }),
        )
        .await;
        create(
            &client,
            "/api/real-interviews",
            json!({ "application_id": id, "date": day(3), "kind": "hr" }),
        )
        .await;
        applications.push(id);
    }
    assert_eq!(priorities(&client).await.len(), 2);

    let started = client
        .post(
            "/api/mock-interviews",
            json!({ "kind": "hr", "question_count": 3, "application_id": applications[0] }),
        )
        .await
        .json();
    let id = started["interview"]["id"].as_str().unwrap();
    client
        .post_multipart(
            &format!("/api/mock-interviews/{id}/answer"),
            &[
                FormPart::Text("index", "0"),
                FormPart::Text("text", "J'ai migré trois services vers Rust."),
            ],
        )
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(priorities(&client).await.len(), 2, "not finished yet");

    client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .assert_status(StatusCode::OK);
    let left = priorities(&client).await;
    assert_eq!(left.len(), 1, "{left:?}");
    assert_eq!(left[0]["application"]["company"], "Boréal");

    // Une candidature sans suite n'a plus d'entretien à préparer.
    client
        .patch(
            &format!("/api/applications/{}", applications[1]),
            json!({ "status": "rejected" }),
        )
        .await
        .assert_status(StatusCode::OK);
    assert!(priorities(&client).await.is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn offers_lead_to_an_application_to_send_and_a_skill(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app, "alex@example.com").await;
    saved_offer(&app, &client, "Acme", 82, &["Kubernetes"]).await;
    saved_offer(&app, &client, "Boréal", 41, &["Kubernetes"]).await;

    let items = priorities(&client).await;
    assert_eq!(items.len(), 2, "{items:?}");
    assert_eq!(items[0]["kind"], "apply");
    assert_eq!(items[0]["application"]["company"], "Acme");
    assert_eq!(items[0]["date"], Value::Null);
    assert_eq!(
        items[1],
        json!({ "kind": "skill", "application": null, "real_interview": null, "date": null,
                "new_offers": null,
                "skill": { "key": "kubernetes", "name": "Kubernetes", "status": "to_learn",
                           "offers": 2 } })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn priorities_stay_private(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = setup(&app, "alice@example.com").await;
    let bob = setup(&app, "bob@example.com").await;
    let acme = create(
        &alice,
        "/api/applications",
        json!({ "company": "Acme", "job_title": "Dev", "status": "applied",
                "follow_up_at": day(-1) }),
    )
    .await;
    create(
        &alice,
        "/api/real-interviews",
        json!({ "application_id": acme, "date": day(2), "kind": "hr" }),
    )
    .await;
    saved_offer(&app, &alice, "Boréal", 90, &[]).await;

    assert_eq!(priorities(&alice).await.len(), 2);
    assert!(priorities(&bob).await.is_empty());
}
