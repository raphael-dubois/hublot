//! Suivi des compétences : ce que Hublot déduit, ce que la personne choisit.

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;

const OFFER: &str = "Vous développerez nos API en Rust et PostgreSQL, déployées avec Kubernetes. \
                     Terraform est un plus.";

async fn setup(app: &TestApp) -> Client {
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put("/api/profile", json!({ "skills": ["Rust", "Postgres"] }))
        .await
        .assert_status(StatusCode::OK);
    client
}

/// Ajoute une annonce et l'analyse (mode démo) ; renvoie son identifiant.
async fn analyzed_offer(client: &Client, company: &str, offer: &str) -> String {
    let created = client
        .post(
            "/api/applications",
            json!({ "company": company, "job_title": "Développeur backend", "offer_text": offer }),
        )
        .await
        .json();
    assert_eq!(created["analysis_todo"], true, "a new offer is to be read");
    let id = created["id"].as_str().unwrap().to_owned();
    let analyzed = client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await;
    analyzed.assert_status(StatusCode::OK);
    assert_eq!(analyzed.json()["analysis_todo"], false);
    id
}

async fn skill(client: &Client, key: &str) -> Value {
    let overview = client.get("/api/skills").await;
    overview.assert_status(StatusCode::OK);
    overview.json()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["key"] == key)
        .cloned()
        .unwrap_or(Value::Null)
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn offers_fill_the_skills_to_learn(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    let empty = client.get("/api/skills").await.json();
    assert_eq!(empty["total"], 2, "the profile alone");
    assert_eq!(empty["offers_analyzed"], 0);

    let acme = analyzed_offer(&client, "Acme", OFFER).await;
    analyzed_offer(&client, "Boréal", "Kubernetes et Docker au quotidien.").await;
    client
        .post(
            "/api/applications",
            json!({ "company": "Marée", "job_title": "Dev", "offer_text": "Python" }),
        )
        .await
        .assert_status(StatusCode::CREATED);

    let overview = client.get("/api/skills").await.json();
    assert_eq!(overview["offers_analyzed"], 2);
    assert_eq!(overview["offers_todo"], 1);
    // La plus demandée d'abord, avec tous les champs du contrat.
    assert_eq!(
        overview["items"][0],
        json!({
            "key": "kubernetes", "name": "Kubernetes", "status": "to_learn", "tracked": false,
            "in_profile": false, "offers": { "total": 2, "required": 2 }, "stories": 0,
            "practice": null, "plan": null, "updated_at": null
        })
    );
    // « Postgres » au profil et « PostgreSQL » dans l'annonce : une seule compétence.
    let postgres = skill(&client, "postgresql").await;
    assert_eq!(postgres["status"], "acquired");
    assert_eq!(postgres["in_profile"], true);
    assert_eq!(postgres["offers"]["total"], 1);
    assert_eq!(
        skill(&client, "terraform").await["offers"],
        json!({ "total": 1, "required": 0 })
    );

    // Une candidature refermée ne demande plus rien.
    client
        .patch(
            &format!("/api/applications/{acme}"),
            json!({ "status": "rejected" }),
        )
        .await
        .assert_status(StatusCode::OK);
    assert!(skill(&client, "terraform").await.is_null());
    assert_eq!(skill(&client, "kubernetes").await["offers"]["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_acquired_skill_joins_the_profile(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    analyzed_offer(&client, "Acme", OFFER).await;

    let learning = client
        .patch("/api/skills/kubernetes", json!({ "status": "learning" }))
        .await;
    learning.assert_status(StatusCode::OK);
    assert_eq!(learning.json()["status"], "learning");
    assert_eq!(learning.json()["tracked"], true);
    assert_eq!(learning.json()["in_profile"], false);

    for _ in 0..2 {
        client
            .patch("/api/skills/kubernetes", json!({ "status": "acquired" }))
            .await
            .assert_status(StatusCode::OK);
    }
    let profile = client.get("/api/profile").await.json();
    assert_eq!(profile["skills"], json!(["Rust", "Postgres", "Kubernetes"]));

    // Rendre le statut automatique : le profil suffit à la dire acquise.
    client
        .delete("/api/skills/kubernetes")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let automatic = skill(&client, "kubernetes").await;
    assert_eq!(automatic["tracked"], false);
    assert_eq!(automatic["status"], "acquired");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn skills_can_be_added_by_hand(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    let added = client.post("/api/skills", json!({ "name": " C++ " })).await;
    added.assert_status(StatusCode::CREATED);
    assert_eq!(added.json()["key"], "cplusplus");
    assert_eq!(added.json()["name"], "C++");
    assert_eq!(added.json()["status"], "to_learn");

    // Déjà connue sous une autre écriture : son statut change, sans doublon.
    let known = client
        .post(
            "/api/skills",
            json!({ "name": "PostgreSQL", "status": "learning" }),
        )
        .await;
    known.assert_status(StatusCode::CREATED);
    assert_eq!(known.json()["in_profile"], true);
    assert_eq!(client.get("/api/skills").await.json()["total"], 3);

    let nameless = client.post("/api/skills", json!({ "name": "  " })).await;
    nameless.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(nameless.json()["error"]["details"]["name"].is_string());

    for (key, body) in [
        ("cplusplus", json!({ "status": "mastered" })),
        ("cplusplus", json!({ "steps_done": [true] })),
    ] {
        client
            .patch(&format!("/api/skills/{key}"), body)
            .await
            .assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    }
    client
        .patch("/api/skills/cobol", json!({ "status": "learning" }))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    client
        .delete("/api/skills/rust")
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn skills_stay_private_and_leave_with_the_account(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = setup(&app).await;
    client
        .post(
            "/api/skills",
            json!({ "name": "Scala", "status": "ignored" }),
        )
        .await
        .assert_status(StatusCode::CREATED);

    let other = app.client();
    other.register("other@example.com").await;
    assert_eq!(other.get("/api/skills").await.json()["total"], 0);
    other
        .patch("/api/skills/scala", json!({ "status": "learning" }))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    app.client()
        .get("/api/skills")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["tracked_skills"][0]["key"], "scala");
    assert_eq!(export["tracked_skills"][0]["status"], "ignored");
    assert_eq!(export["ai_settings"]["auto_analysis"], true);

    client
        .request(
            axum::http::Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM tracked_skills")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_a_changed_offer_is_to_be_read_again(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    let id = analyzed_offer(&client, "Acme", OFFER).await;
    let path = format!("/api/applications/{id}");
    let before = client.get(&path).await.json();

    let todo = |response: Value| response["analysis_todo"].as_bool().unwrap();
    let same = json!({ "offer_text": OFFER, "status": "applied" });
    assert!(!todo(client.patch(&path, same).await.json()));
    let changed = json!({ "offer_text": "Python et Docker." });
    assert!(todo(client.patch(&path, changed).await.json()));
    // Toujours à lire après une autre modification, plus rien à lire sans annonce.
    assert!(todo(
        client.patch(&path, json!({ "notes": "a" })).await.json()
    ));
    let list = client.get("/api/applications?analysis_todo=true").await;
    assert_eq!(list.json()["total"], 1);
    assert!(!todo(
        client
            .patch(&path, json!({ "offer_text": null }))
            .await
            .json()
    ));
    let list = client.get("/api/applications?analysis_todo=true").await;
    assert_eq!(list.json()["total"], 0);

    // Une analyse n'est pas une modification de la personne.
    let edited = client.get(&path).await.json();
    let analyzed = client.post_empty(&format!("{path}/analyze")).await.json();
    assert_eq!(analyzed["updated_at"], edited["updated_at"]);
    assert_eq!(before["created_at"], analyzed["created_at"]);
}
