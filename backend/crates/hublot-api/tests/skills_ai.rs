//! Ce que l'IA lit et écrit sur les compétences : le plan d'apprentissage
//! (`POST /api/skills/{key}/plan`) et les noms donnés à l'analyse d'une annonce.

mod common;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::structured::{RequestPart, StructuredRequest};
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::{Language, SkillStatus};
use hublot_core::repo;
use serde_json::{Value, json};
use sqlx::PgPool;

const PLAN: &str = "/api/skills/kubernetes/plan";

/// Répond comme le mode démo et garde ce qui lui a été envoyé.
#[derive(Default)]
struct RecordingProvider {
    /// Données lues pour chaque plan, dans l'ordre des demandes.
    plans: Mutex<Vec<String>>,
    /// Noms de compétences donnés à la dernière analyse d'annonce.
    known_skills: Mutex<Vec<String>>,
    /// Réponse imposée, à la place de celle du mode démo.
    answer: Option<Value>,
    /// Base où la personne marque la compétence acquise pendant l'écriture.
    changes_mind_in: Option<PgPool>,
}

#[async_trait]
impl AiProvider for RecordingProvider {
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        assert_eq!(request.task, "skill_plan");
        let data: Vec<&str> = request
            .parts
            .iter()
            .filter_map(|part| match part {
                RequestPart::Data(text) => Some(text.as_str()),
                _ => None,
            })
            .collect();
        self.plans.lock().unwrap().push(data.join("\n"));
        if let Some(pool) = &self.changes_mind_in {
            let user_id = sqlx::query_scalar("SELECT id FROM users")
                .fetch_one(pool)
                .await
                .unwrap();
            repo::skills::save(pool, user_id, "Kubernetes", SkillStatus::Acquired, None)
                .await
                .unwrap();
        }
        Ok(self.answer.clone().unwrap_or(request.demo.clone()))
    }

    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        *self.known_skills.lock().unwrap() = request.known_skills.to_vec();
        MockProvider.analyze_offer(request).await
    }

    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        MockProvider.extract_stories(request).await
    }

    async fn interview_next(
        &self,
        request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        MockProvider.interview_next(request).await
    }

    async fn evaluate_interview(
        &self,
        request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        MockProvider.evaluate_interview(request).await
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

/// Compte avec un profil et une clé Gemini de test.
async fn person(app: &TestApp) -> Client {
    let client = app.client();
    client.register("alex@example.com").await;
    client.add_gemini_key().await;
    client
        .put(
            "/api/profile",
            json!({ "target_role": "Développeuse backend", "skills": ["Rust"] }),
        )
        .await
        .assert_status(StatusCode::OK);
    client
}

/// Ajoute une candidature et fait analyser son annonce.
async fn read_offer(client: &Client, job_title: &str, offer: &str) -> String {
    let created = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": job_title, "offer_text": offer }),
        )
        .await
        .json();
    let id = created["id"].as_str().unwrap().to_owned();
    client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await
        .assert_status(StatusCode::OK);
    id
}

async fn kubernetes(client: &Client) -> Value {
    client.get("/api/skills").await.json()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["key"] == "kubernetes")
        .cloned()
        .unwrap_or(Value::Null)
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_plan_is_written_checked_then_replaced(pool: PgPool) {
    // Sans clé, en mode démo.
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    read_offer(&client, "Développeuse Rust", "Rust et Kubernetes.").await;
    assert_eq!(kubernetes(&client).await["status"], "to_learn");

    let written = client.post_empty(PLAN).await;
    written.assert_status(StatusCode::OK);
    let skill = written.json();
    assert_eq!(skill["status"], "learning", "asking for a plan is starting");
    assert_eq!(skill["tracked"], true);
    assert_eq!(skill["in_profile"], false);
    let steps = skill["plan"]["steps"].as_array().unwrap();
    assert_eq!(steps.len(), 5);
    assert_eq!(steps[0]["title"], "Faire le point sur Kubernetes");
    assert!(steps.iter().all(|step| step["done"] == false));
    let written_at = skill["plan"]["generated_at"].as_str().unwrap();
    assert!(written_at.ends_with('Z'), "{written_at}");
    assert_eq!(kubernetes(&client).await, skill, "the plan is kept");

    let done = json!({ "steps_done": [true, true, false, false, false] });
    let checked = client.patch("/api/skills/kubernetes", done).await;
    checked.assert_status(StatusCode::OK);
    assert_eq!(checked.json()["plan"]["steps"][1]["done"], true);
    let export = client.get("/api/account/export").await.json();
    assert_eq!(
        export["tracked_skills"][0]["plan"]["steps"][1]["done"],
        true
    );

    let replaced = client.post_empty(PLAN).await.json();
    let steps = replaced["plan"]["steps"].as_array().unwrap();
    assert!(steps.iter().all(|step| step["done"] == false));

    // Revenir à l'automatique efface aussi le plan.
    client
        .delete("/api/skills/kubernetes")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(kubernetes(&client).await["plan"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_plan_is_based_on_the_offers_that_ask_for_the_skill(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let client = person(&app).await;
    read_offer(
        &client,
        "Développeuse plateforme",
        "Kubernetes est un plus.",
    )
    .await;
    read_offer(&client, "Développeuse Rust", "Rust et Kubernetes.").await;
    read_offer(&client, "Développeuse web", "Docker au quotidien.").await;
    let closed = read_offer(&client, "Architecte", "Kubernetes partout.").await;
    client
        .patch(
            &format!("/api/applications/{closed}"),
            json!({ "status": "rejected" }),
        )
        .await
        .assert_status(StatusCode::OK);

    // Une réalisation tirée d'une note devenue privée ne part pas.
    let note = client
        .post(
            "/api/notes",
            json!({
                "title": "Projet confidentiel",
                "content": "J'ai repris le déploiement d'un client. J'étais chargée du calendrier. \
                            J'ai automatisé chaque étape. Le déploiement prend dix minutes.",
                "kind": "work_journal"
            }),
        )
        .await
        .json();
    let note_path = format!("/api/notes/{}", note["id"].as_str().unwrap());
    client
        .post_empty(&format!("{note_path}/extract-stories"))
        .await
        .assert_status(StatusCode::CREATED);
    client
        .patch(&note_path, json!({ "is_private": true }))
        .await
        .assert_status(StatusCode::OK);

    client.post_empty(PLAN).await.assert_status(StatusCode::OK);
    client
        .patch(
            "/api/skills/kubernetes",
            json!({ "steps_done": [true, false, false, false, false] }),
        )
        .await
        .assert_status(StatusCode::OK);
    client.post_empty(PLAN).await.assert_status(StatusCode::OK);

    let plans = provider.plans.lock().unwrap();
    let first = &plans[0];
    assert!(first.contains("- Nom : Kubernetes"));
    assert!(first.contains("Poste visé : Développeuse backend"));
    let required = first.find("Développeuse Rust (compétence exigée)").unwrap();
    let nice_to_have = first
        .find("Développeuse plateforme (compétence appréciée)")
        .unwrap();
    assert!(required < nice_to_have, "the most demanding offers first");
    assert!(first.contains("Kubernetes est un plus."), "with their text");
    for absent in ["Développeuse web", "Architecte", "confidentiel", "Alex"] {
        assert!(!first.contains(absent), "{absent} should not be sent");
    }
    // Refaire le plan : l'IA sait ce qui est déjà fait.
    assert!(!first.contains("Étape déjà faite"));
    assert!(plans[1].contains("Étape déjà faite : Faire le point sur Kubernetes"));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_plan_stays_out_of_reach_of_others(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    read_offer(&client, "Développeuse Rust", "Kubernetes.").await;

    let other = app.client();
    other.register("other@example.com").await;
    other
        .post_empty(PLAN)
        .await
        .assert_status(StatusCode::NOT_FOUND);
    app.client()
        .post_empty(PLAN)
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    client
        .post_empty("/api/skills/cobol/plan")
        .await
        .assert_status(StatusCode::NOT_FOUND);
    assert_eq!(kubernetes(&client).await["tracked"], false);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn without_a_key_nothing_is_saved(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put("/api/profile", json!({ "skills": ["Kubernetes"] }))
        .await
        .assert_status(StatusCode::OK);

    let refused = client.post_empty(PLAN).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    // Une compétence inconnue se voit avant l'absence de clé.
    client
        .post_empty("/api/skills/cobol/plan")
        .await
        .assert_status(StatusCode::NOT_FOUND);
    let skill = kubernetes(&client).await;
    assert_eq!(
        (&skill["tracked"], &skill["plan"]),
        (&json!(false), &Value::Null)
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_unusable_answer_keeps_the_previous_plan(pool: PgPool) {
    let steps = json!([
        { "title": "Lire", "detail": "La documentation." },
        { "title": "Pratiquer", "detail": "Un exercice." }
    ]);
    let too_short = Arc::new(RecordingProvider {
        answer: Some(json!({ "steps": steps })),
        ..RecordingProvider::default()
    });
    let providers: [Arc<dyn AiProvider>; 2] = [too_short, Arc::new(FailingProvider)];
    for provider in providers {
        // Le premier plan vient du mode démo, le second d'une IA en défaut.
        let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), provider);
        let client = app.client();
        client
            .register(&format!("{}@example.com", uuid::Uuid::new_v4()))
            .await;
        client
            .post("/api/skills", json!({ "name": "Kubernetes" }))
            .await
            .assert_status(StatusCode::CREATED);
        client.post_empty(PLAN).await.assert_status(StatusCode::OK);
        client
            .patch("/api/skills/kubernetes", json!({ "status": "to_learn" }))
            .await
            .assert_status(StatusCode::OK);
        let before = kubernetes(&client).await;
        client.add_gemini_key().await;

        let failed = client.post_empty(PLAN).await;
        failed.assert_status(StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(failed.error_code(), "AI_PROVIDER_ERROR");
        assert_eq!(kubernetes(&client).await, before);
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_choice_made_while_the_ai_writes_is_kept(pool: PgPool) {
    let provider = Arc::new(RecordingProvider {
        changes_mind_in: Some(pool.clone()),
        ..RecordingProvider::default()
    });
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider);
    let client = person(&app).await;
    client
        .post("/api/skills", json!({ "name": "Kubernetes" }))
        .await
        .assert_status(StatusCode::CREATED);

    let written = client.post_empty(PLAN).await.json();
    assert_eq!(written["status"], "acquired");
    assert_eq!(written["plan"]["steps"].as_array().unwrap().len(), 5);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_skill_seen_only_in_an_achievement_is_not_named_to_the_ai(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let client = person(&app).await;
    client
        .post(
            "/api/stories",
            json!({
                "title": "Audit", "situation": "s", "task": "t", "action": "a", "result": "r",
                "skills": ["Projet Neptune"]
            }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    client
        .post("/api/skills", json!({ "name": "Scala" }))
        .await
        .assert_status(StatusCode::CREATED);
    read_offer(&client, "Développeuse Rust", "Rust et Kubernetes.").await;

    // Sa note est peut-être privée ; le profil et les choix de la personne, non.
    let mut known = provider.known_skills.lock().unwrap().clone();
    known.sort();
    assert_eq!(known, ["Rust", "Scala"]);
}
