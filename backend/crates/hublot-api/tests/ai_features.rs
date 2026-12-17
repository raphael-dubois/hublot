//! Fonctions IA en mode démo : analyse d'offre, extraction STAR, mémoire de
//! carrière (CRUD), et règle des notes privées.

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;

const LONG_NOTE: &str = "La base clients saturait chaque lundi matin. J'ai analysé les requêtes lentes avec EXPLAIN. J'ai ajouté deux index et réécrit la pagination. Le temps de réponse est passé de 4 s à 300 ms.\n\nLe déploiement prenait une heure et bloquait l'équipe. J'ai automatisé la CI avec Docker et GitHub Actions. J'ai documenté la procédure pour toute l'équipe. Un déploiement prend maintenant dix minutes.";

async fn setup(client: &Client) {
    client.register("alex@example.com").await;
    client
        .put(
            "/api/profile",
            json!({ "target_role": "Développeur backend", "skills": ["Rust", "PostgreSQL", "Docker"] }),
        )
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn analyze_fills_match_analysis_in_demo_mode(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    setup(&client).await;

    let application = client
        .post(
            "/api/applications",
            json!({
                "company": "Acme",
                "job_title": "Développeur backend Rust",
                "offer_text": "Vous développerez nos API en Rust et PostgreSQL. Kubernetes est un plus."
            }),
        )
        .await
        .json();
    let id = application["id"].as_str().unwrap();

    let response = client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await;
    response.assert_status(StatusCode::OK);
    let analysis = response.json()["match_analysis"].clone();
    let score = analysis["score"].as_i64().unwrap();
    assert!((0..=100).contains(&score));
    assert!(analysis["summary"].as_str().unwrap().contains("Acme"));
    for list in ["strengths", "gaps", "likely_questions", "advice"] {
        assert!(!analysis[list].as_array().unwrap().is_empty(), "{list}");
    }
    assert!(analysis["analyzed_at"].as_str().unwrap().ends_with('Z'));

    // Enregistrée : visible à la relecture de la candidature.
    let stored = client.get(&format!("/api/applications/{id}")).await.json();
    assert_eq!(stored["match_analysis"], analysis);

    // Isolation : un autre utilisateur ne peut pas analyser cette candidature.
    let other = app.client();
    other.register("other@example.com").await;
    other
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn extract_stories_from_a_public_note(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    setup(&client).await;

    let note = client
        .post(
            "/api/notes",
            json!({ "title": "Sprint 12", "content": LONG_NOTE, "kind": "work_journal", "tags": ["postgres"] }),
        )
        .await
        .json();
    let note_id = note["id"].as_str().unwrap();

    let response = client
        .post_empty(&format!("/api/notes/{note_id}/extract-stories"))
        .await;
    response.assert_status(StatusCode::CREATED);
    let body = response.json();
    assert!(body.get("total").is_none(), "extraction returns items only");
    let items = body["items"].as_array().unwrap();
    assert!((1..=3).contains(&items.len()));
    for story in items {
        assert_eq!(story["source_note_id"], note_id);
        for part in ["title", "situation", "task", "action", "result"] {
            assert!(!story[part].as_str().unwrap().is_empty(), "{part}");
        }
    }

    let note = client.get(&format!("/api/notes/{note_id}")).await.json();
    assert!(
        note["stories_extracted_at"]
            .as_str()
            .unwrap()
            .ends_with('Z')
    );

    let stories = client.get("/api/stories").await.json();
    assert_eq!(stories["total"], items.len());
    assert_eq!(
        client.get("/api/dashboard").await.json()["stories_count"],
        items.len()
    );
}

/// Nombre d'histoires STAR placées dans le contexte envoyé à l'IA.
async fn ai_story_count(pool: &PgPool, user_id: uuid::Uuid) -> usize {
    hublot_core::ai::context::load_sources(pool, user_id, "Alex Martin", None)
        .await
        .unwrap()
        .stories
        .len()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn stories_of_a_note_made_private_leave_the_ai_context(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    setup(&client).await;
    let user_id: uuid::Uuid =
        sqlx::query_scalar("SELECT id FROM users WHERE email = 'alex@example.com'")
            .fetch_one(&pool)
            .await
            .unwrap();

    let note = client
        .post(
            "/api/notes",
            json!({ "title": "Sprint 12", "content": LONG_NOTE, "kind": "work_journal" }),
        )
        .await
        .json();
    let note_id = note["id"].as_str().unwrap();
    let extracted = client
        .post_empty(&format!("/api/notes/{note_id}/extract-stories"))
        .await
        .json()["items"]
        .as_array()
        .unwrap()
        .len();
    assert!(extracted > 0);
    // Une histoire écrite à la main, sans note source.
    client
        .post(
            "/api/stories",
            json!({
                "title": "Migration", "situation": "s", "task": "t", "action": "a", "result": "r"
            }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    assert_eq!(ai_story_count(&pool, user_id).await, extracted + 1);

    client
        .patch(
            &format!("/api/notes/{note_id}"),
            json!({ "is_private": true }),
        )
        .await
        .assert_status(StatusCode::OK);

    // L'IA ne lit plus que l'histoire écrite à la main...
    assert_eq!(ai_story_count(&pool, user_id).await, 1);
    // ...mais la mémoire de carrière les montre toutes.
    assert_eq!(
        client.get("/api/stories").await.json()["total"],
        extracted + 1
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn private_notes_are_refused_before_any_ai_call(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    setup(&client).await;

    let note = client
        .post(
            "/api/notes",
            json!({ "title": "Confidentiel", "content": LONG_NOTE, "is_private": true }),
        )
        .await
        .json();
    let note_id = note["id"].as_str().unwrap();

    let response = client
        .post_empty(&format!("/api/notes/{note_id}/extract-stories"))
        .await;
    response.assert_status(StatusCode::FORBIDDEN);
    assert_eq!(response.error_code(), "NOTE_PRIVATE");

    assert_eq!(client.get("/api/stories").await.json()["total"], 0);
    let note = client.get(&format!("/api/notes/{note_id}")).await.json();
    assert_eq!(note["stories_extracted_at"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn career_stories_crud_search_and_isolation(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let invalid = client
        .post("/api/stories", json!({ "title": "Incomplète" }))
        .await;
    invalid.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = invalid.json()["error"]["details"].clone();
    for field in ["situation", "task", "action", "result"] {
        assert!(details[field].is_string(), "{field}");
    }

    let created = client
        .post(
            "/api/stories",
            json!({
                "title": "Réduction du temps de déploiement",
                "situation": "Déploiements manuels d'une heure",
                "task": "Fiabiliser et accélérer les mises en production",
                "action": "J'ai mis en place une CI/CD avec GitHub Actions",
                "result": "Déploiement en 10 minutes, zéro incident en 3 mois",
                "skills": ["CI/CD", "GitHub Actions"]
            }),
        )
        .await;
    created.assert_status(StatusCode::CREATED);
    let story = created.json();
    assert_eq!(story["source_note_id"], Value::Null);
    let id = story["id"].as_str().unwrap();

    let patched = client
        .patch(
            &format!("/api/stories/{id}"),
            json!({ "result": "Déploiement en 8 minutes" }),
        )
        .await;
    patched.assert_status(StatusCode::OK);
    assert_eq!(patched.json()["result"], "Déploiement en 8 minutes");
    assert_eq!(patched.json()["title"], "Réduction du temps de déploiement");

    assert_eq!(client.get("/api/stories?q=github").await.json()["total"], 1);
    assert_eq!(
        client.get("/api/stories?q=kubernetes").await.json()["total"],
        0
    );

    let other = app.client();
    other.register("other@example.com").await;
    other
        .get(&format!("/api/stories/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    other
        .delete(&format!("/api/stories/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);

    client
        .delete(&format!("/api/stories/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .get(&format!("/api/stories/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}
