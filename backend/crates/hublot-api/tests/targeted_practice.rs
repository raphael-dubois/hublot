//! S'entraîner sur une compétence : de la simulation ciblée à la note visible
//! dans le suivi, et ce que l'IA reçoit et renvoie pour y arriver.

mod common;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, FormPart, TestApp, test_config};
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, SkillDraft, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::Language;
use hublot_core::repo::MIGRATOR;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const VAGUE: &str = "Oui, un peu.";
const PRECISE: &str = "Par exemple, chez Acme, notre mise en production prenait deux heures et \
    échouait une fois sur trois. J'ai décrit les services, automatisé les vérifications et formé \
    l'équipe. En un mois, elle prenait dix minutes et nous n'avons plus eu un seul échec, ce qui \
    nous a permis de livrer chaque jour au lieu d'une fois par semaine.";

async fn start(client: &Client, body: Value) -> Value {
    let response = client.post("/api/mock-interviews", body).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

async fn answer(client: &Client, id: &str, index: i32, text: &str) -> Value {
    let response = client
        .post_multipart(
            &format!("/api/mock-interviews/{id}/answer"),
            &[
                FormPart::Text("index", &index.to_string()),
                FormPart::Text("text", text),
            ],
        )
        .await;
    response.assert_status(StatusCode::OK);
    response.json()
}

async fn finish(client: &Client, id: &str) -> Value {
    let response = client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await;
    response.assert_status(StatusCode::OK);
    response.json()
}

/// Simulation de 3 questions sur Kubernetes, menée à son terme.
async fn practise(client: &Client, text: &str) -> Value {
    let started = start(
        client,
        json!({ "kind": "mixed", "question_count": 3, "focus_skills": ["Kubernetes"] }),
    )
    .await;
    let id = started["interview"]["id"].as_str().unwrap();
    for index in 0..3 {
        answer(client, id, index, text).await;
    }
    finish(client, id).await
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

/// Compte qui suit déjà Kubernetes.
async fn learner(app: &TestApp, email: &str) -> (Client, Uuid) {
    let client = app.client();
    let user = client.register(email).await;
    client
        .post(
            "/api/skills",
            json!({ "name": "Kubernetes", "status": "learning" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    (client, user["id"].as_str().unwrap().parse().unwrap())
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_targeted_interview_ends_up_in_the_skills(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, _) = learner(&app, "alex@example.com").await;
    assert_eq!(skill(&client, "kubernetes").await["practice"], Value::Null);

    let started = start(
        &client,
        json!({ "kind": "mixed", "question_count": 6, "focus_skills": [" K8s ", "Anglais"] }),
    )
    .await;
    assert_eq!(
        started["interview"]["focus_skills"],
        json!(["K8s", "Anglais"])
    );
    let id = started["interview"]["id"].as_str().unwrap();
    let mut questions = vec![started["turn"]["question_text"].to_string()];
    for index in 0..6 {
        let reply = answer(&client, id, index, PRECISE).await;
        questions.push(reply["next_turn"]["question_text"].to_string());
    }
    let naming = |name: &str| questions.iter().filter(|q| q.contains(name)).count();
    assert_eq!((naming("K8s"), naming("Anglais")), (2, 2), "{questions:?}");

    // En cours, elle ne compte pas encore.
    assert_eq!(skill(&client, "kubernetes").await["practice"], Value::Null);
    let finished = finish(&client, id).await;
    let notes = finished["evaluation"]["skills"].as_array().unwrap();
    assert_eq!(notes[0]["name"], "K8s");
    assert_eq!(notes[1]["name"], "Anglais");
    assert!(notes[0]["comment"].as_str().unwrap().contains("K8s"));
    let first = notes[0]["score"].as_i64().unwrap();

    // « K8s » et « Kubernetes » sont la même compétence du suivi.
    let practice = skill(&client, "kubernetes").await["practice"].clone();
    assert_eq!(
        practice,
        json!({
            "count": 1,
            "last_score": first,
            "best_score": first,
            "last_at": finished["interview"]["ended_at"],
        })
    );

    let second = practise(&client, VAGUE).await;
    let last = second["evaluation"]["skills"][0]["score"].as_i64().unwrap();
    assert!(last < first, "{last} / {first}");
    let practice = skill(&client, "kubernetes").await["practice"].clone();
    assert_eq!(practice["count"], 2);
    assert_eq!(practice["last_score"], last);
    assert_eq!(practice["best_score"], first);

    // Ces notes ne pèsent pas dans le score global, partent avec l'export, et
    // disparaissent avec leur simulation.
    let criteria = second["evaluation"]["criteria"].as_array().unwrap();
    let mean = criteria
        .iter()
        .map(|c| c["score"].as_f64().unwrap())
        .sum::<f64>()
        / criteria.len() as f64;
    assert_eq!(second["evaluation"]["overall_score"], mean.round() as i64);
    let export = client.get("/api/account/export").await.json();
    assert_eq!(
        export["mock_interviews"][0]["evaluation"]["skills"][0]["name"],
        "K8s"
    );
    client
        .delete(&format!("/api/mock-interviews/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let practice = skill(&client, "kubernetes").await["practice"].clone();
    assert_eq!(
        (&practice["count"], &practice["best_score"]),
        (&json!(1), &json!(last))
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn focus_skills_are_validated_and_optional(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let long = "é".repeat(81);
    for refused in [json!(["A", "B", "C", "D"]), json!([long])] {
        let response = client
            .post(
                "/api/mock-interviews",
                json!({ "kind": "mixed", "focus_skills": refused }),
            )
            .await;
        response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(response.json()["error"]["details"]["focus_skills"].is_string());
    }
    let list = client.get("/api/mock-interviews").await.json();
    assert_eq!(list["total"], 0, "nothing is saved");

    // Absente, vide ou nulle : une simulation comme avant.
    for body in [
        json!({ "kind": "hr", "question_count": 3 }),
        json!({ "kind": "hr", "question_count": 3, "focus_skills": [" "] }),
        json!({ "kind": "hr", "question_count": 3, "focus_skills": null }),
    ] {
        let started = start(&client, body).await;
        assert_eq!(started["interview"]["focus_skills"], json!([]));
        let id = started["interview"]["id"].as_str().unwrap();
        let reply = answer(&client, id, 0, VAGUE).await;
        assert_eq!(
            reply["next_turn"]["question_text"],
            "Qu'est-ce qui vous a donné envie de postuler chez nous ?"
        );
        assert_eq!(finish(&client, id).await["evaluation"]["skills"], json!([]));
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn practice_stays_private_and_needs_a_key(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let (alice, _) = learner(&app, "alice@example.com").await;
    let (bob, _) = learner(&app, "bob@example.com").await;
    practise(&alice, PRECISE).await;
    assert_eq!(skill(&alice, "kubernetes").await["practice"]["count"], 1);
    assert_eq!(skill(&bob, "kubernetes").await["practice"], Value::Null);

    let body = json!({ "kind": "mixed", "focus_skills": ["Kubernetes"] });
    app.client()
        .post("/api/mock-interviews", body.clone())
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let without_demo = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    let carol = without_demo.client();
    carol.register("carol@example.com").await;
    let refused = carol.post("/api/mock-interviews", body).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    let list = carol.get("/api/mock-interviews").await.json();
    assert_eq!(list["total"], 0, "nothing is saved");
}

/// Répond comme le mode démo, garde le contexte reçu et n'évalue que la
/// deuxième compétence.
#[derive(Default)]
struct ForgetfulProvider {
    contexts: Mutex<Vec<String>>,
}

#[async_trait]
impl AiProvider for ForgetfulProvider {
    async fn interview_next(
        &self,
        request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        self.contexts
            .lock()
            .unwrap()
            .push(request.context.to_owned());
        MockProvider.interview_next(request).await
    }

    async fn evaluate_interview(
        &self,
        request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        self.contexts
            .lock()
            .unwrap()
            .push(request.context.to_owned());
        let draft = MockProvider.evaluate_interview(request).await?;
        Ok(EvaluationDraft {
            skills: vec![SkillDraft {
                number: 2,
                score: 81,
                comment: "Un cas réel, bien raconté.".to_owned(),
            }],
            ..draft
        })
    }

    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        MockProvider.analyze_offer(request).await
    }

    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        MockProvider.extract_stories(request).await
    }

    async fn synthesize_speech(
        &self,
        _: &str,
        _: &str,
        _: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        Ok(None)
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_skill_the_ai_forgets_breaks_nothing(pool: PgPool) {
    let provider = Arc::new(ForgetfulProvider::default());
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let (client, _) = learner(&app, "alex@example.com").await;
    client.add_gemini_key().await;

    let started = start(
        &client,
        json!({ "kind": "technical", "focus_skills": ["Kubernetes", "Rust"] }),
    )
    .await;
    let id = started["interview"]["id"].as_str().unwrap();
    answer(&client, id, 0, PRECISE).await;
    let finished = finish(&client, id).await;
    let forgotten = "L'entretien ne l'a pas assez abordée pour la noter : note neutre de 50.";
    assert_eq!(
        finished["evaluation"]["skills"],
        json!([
            { "name": "Kubernetes", "score": 50, "comment": forgotten },
            { "name": "Rust", "score": 81, "comment": "Un cas réel, bien raconté." },
        ])
    );
    assert_eq!(
        skill(&client, "kubernetes").await["practice"]["last_score"],
        50
    );

    // À chaque appel, les compétences sont dans les données, numérotées.
    let contexts = provider.contexts.lock().unwrap();
    assert_eq!(contexts.len(), 3);
    for context in contexts.iter() {
        assert!(context.starts_with("<<<USER_DATA>>>") && context.ends_with("<<<END_USER_DATA>>>"));
        assert!(context.contains("## Compétences à travailler\n1. Kubernetes\n2. Rust\n"));
    }
}

#[sqlx::test(migrations = false)]
async fn interviews_from_the_previous_version_go_on(pool: PgPool) {
    MIGRATOR.run_to(11, &pool).await.unwrap();
    let app = TestApp::new(pool.clone());
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let user_id: Uuid = user["id"].as_str().unwrap().parse().unwrap();

    // Écrites comme le faisait la version d'avant : ni compétence, ni note.
    let evaluation = json!({
        "overall_score": 72,
        "verdict": "Prêt, avec quelques ajustements",
        "criteria": [{ "key": "clarity", "label": "Clarté", "score": 72, "comment": "Bien." }],
        "per_question": [],
        "strengths": ["Clair"],
        "improvements": ["Chiffrer"],
        "next_steps": ["Recommencer"]
    });
    let (finished, started) = (Uuid::new_v4(), Uuid::new_v4());
    for (id, evaluation) in [(finished, Some(evaluation)), (started, None)] {
        sqlx::query(
            "INSERT INTO mock_interviews (id, user_id, kind, question_count, interviewer, status, \
             overall_score, evaluation, ended_at) \
             VALUES ($1, $2, 'hr', 3, '{\"name\": \"Claire\", \"role\": \"Recruteuse\"}', \
             CASE WHEN $3 IS NULL THEN 'in_progress' ELSE 'completed' END, \
             ($3 ->> 'overall_score')::integer, $3, CASE WHEN $3 IS NOT NULL THEN now() END)",
        )
        .bind(id)
        .bind(user_id)
        .bind(evaluation)
        .execute(&pool)
        .await
        .unwrap();
    }
    sqlx::query(
        "INSERT INTO mock_interview_turns (interview_id, turn_index, question_text) \
         VALUES ($1, 0, 'Bonjour, présentez-vous.')",
    )
    .bind(started)
    .execute(&pool)
    .await
    .unwrap();
    MIGRATOR.run(&pool).await.unwrap();

    let detail = client
        .get(&format!("/api/mock-interviews/{finished}"))
        .await;
    detail.assert_status(StatusCode::OK);
    let detail = detail.json();
    assert_eq!(detail["focus_skills"], json!([]));
    assert_eq!(detail["evaluation"]["overall_score"], 72);
    assert_eq!(detail["evaluation"]["skills"], json!([]));

    // Celle qui était en cours reprend où elle en était, jusqu'au bilan.
    let id = started.to_string();
    for index in 0..3 {
        answer(&client, &id, index, PRECISE).await;
    }
    let ended = finish(&client, &id).await;
    assert_eq!(ended["interview"]["status"], "completed");
    assert_eq!(ended["evaluation"]["skills"], json!([]));

    for path in ["/api/skills", "/api/stats/progress", "/api/account/export"] {
        client.get(path).await.assert_status(StatusCode::OK);
    }
}
