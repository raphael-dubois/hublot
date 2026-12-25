//! Comparaison de deux candidatures : `GET` et `POST /api/applications/compare`.

mod common;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::{Method, StatusCode};
use common::{Client, FailingProvider, TestApp, test_config};
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::structured::{RequestPart, StructuredRequest};
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::Language;
use hublot_core::repo::storage;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const COMPARE: &str = "/api/applications/compare";

/// Répond comme le mode démo et garde ce qui lui a été envoyé.
#[derive(Default)]
struct RecordingProvider {
    /// Données lues pour chaque comparaison.
    read: Mutex<Vec<String>>,
    /// Réponse imposée, à la place de celle du mode démo.
    answer: Option<Value>,
    /// Requête SQL exécutée pendant que l'IA écrit.
    meanwhile: Option<(PgPool, &'static str)>,
}

#[async_trait]
impl AiProvider for RecordingProvider {
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        assert_eq!(request.task, "offer_comparison");
        let data: Vec<&str> = request
            .parts
            .iter()
            .filter_map(|part| match part {
                RequestPart::Data(text) => Some(text.as_str()),
                _ => None,
            })
            .collect();
        self.read.lock().unwrap().push(data.join("\n"));
        if let Some((pool, sql)) = &self.meanwhile {
            sqlx::query(*sql).execute(pool).await.unwrap();
        }
        Ok(self.answer.clone().unwrap_or(request.demo.clone()))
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

/// Compte avec un profil et deux candidatures : Acme convient mieux que Boréal.
async fn person(app: &TestApp, email: &str) -> (Client, String, String) {
    let client = app.client();
    client.register(email).await;
    client
        .put(
            "/api/profile",
            json!({
                "target_role": "Développeuse backend", "location": "Lyon",
                "skills": ["Rust"], "contract_types": ["cdi"]
            }),
        )
        .await
        .assert_status(StatusCode::OK);
    let acme = add_offer(
        &client,
        json!({
            "company": "Acme", "job_title": "Développeuse Rust", "contract_type": "cdi",
            "location": "Lyon", "remote_policy": "remote", "salary": "45 k€",
            "offer_text": "Rust et Kubernetes.", "notes": "Contact : Jeanne"
        }),
    )
    .await;
    let boreal = add_offer(
        &client,
        json!({
            "company": "Boréal", "job_title": "Développeuse web", "contract_type": "cdd",
            "remote_policy": "onsite", "offer_text": "Vous ferez du React."
        }),
    )
    .await;
    (client, acme, boreal)
}

async fn add_offer(client: &Client, body: Value) -> String {
    let created = client.post("/api/applications", body).await;
    created.assert_status(StatusCode::CREATED);
    created.json()["id"].as_str().unwrap().to_owned()
}

fn pair(first: &str, second: &str) -> Value {
    json!({ "first_id": first, "second_id": second })
}

async fn saved(client: &Client, first: &str, second: &str) -> Value {
    let response = client
        .get(&format!("{COMPARE}?first={first}&second={second}"))
        .await;
    response.assert_status(StatusCode::OK);
    response.json()["comparison"].clone()
}

async fn count(pool: &PgPool) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM offer_comparisons")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_opinion_is_kept_whatever_the_order_of_the_pair(pool: PgPool) {
    // Sans clé, en mode démo.
    let app = TestApp::new(pool.clone());
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    assert_eq!(saved(&client, &acme, &boreal).await, Value::Null);

    let written = client.post(COMPARE, pair(&acme, &boreal)).await;
    written.assert_status(StatusCode::OK);
    let comparison = written.json();
    let mut ids = [
        comparison["first_id"].as_str().unwrap(),
        comparison["second_id"].as_str().unwrap(),
    ];
    ids.sort_unstable();
    let mut expected = [acme.as_str(), boreal.as_str()];
    expected.sort_unstable();
    assert_eq!(ids, expected);
    assert_eq!(comparison["preferred_id"], acme);
    assert_eq!(
        comparison["summary"],
        "Acme se détache : télétravail, contrat."
    );
    let points = comparison["points"].as_array().unwrap();
    assert_eq!(points.len(), 4);
    assert_eq!(points[0]["topic"], "Compatibilité");
    assert_eq!(points[0]["preferred_id"], Value::Null, "not analyzed yet");
    assert_eq!(points[3]["preferred_id"], acme);
    assert_eq!(
        comparison["questions"][0],
        "Boréal : quelle est la fourchette de salaire ?"
    );
    assert_eq!(comparison["outdated"], false);
    assert!(comparison["compared_at"].as_str().unwrap().ends_with('Z'));

    assert_eq!(saved(&client, &acme, &boreal).await, comparison);
    assert_eq!(saved(&client, &boreal, &acme).await, comparison);
    // Un nouvel avis remplace le précédent, dans les deux sens.
    client
        .post(COMPARE, pair(&boreal, &acme))
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(count(&pool).await, 1);

    let third = add_offer(&client, json!({ "company": "Céleste", "job_title": "Dev" })).await;
    assert_eq!(saved(&client, &acme, &third).await, Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn nothing_is_preferred_between_twin_offers(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, acme, _) = person(&app, "alex@example.com").await;
    let mut twin = client
        .get(&format!("/api/applications/{acme}"))
        .await
        .json();
    twin["company"] = json!("Acme Sud");
    let twin = add_offer(&client, twin).await;

    let comparison = client.post(COMPARE, pair(&acme, &twin)).await.json();
    assert_eq!(comparison["preferred_id"], Value::Null);
    let points = comparison["points"].as_array().unwrap();
    assert!(points.iter().all(|point| point["preferred_id"].is_null()));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_opinion_is_outdated_once_an_offer_changes(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    let other = add_offer(&client, json!({ "company": "Céleste", "job_title": "Dev" })).await;
    client
        .post(COMPARE, pair(&acme, &boreal))
        .await
        .assert_status(StatusCode::OK);

    let edit = json!({ "salary": "50 k€" });
    client
        .patch(&format!("/api/applications/{other}"), edit.clone())
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(saved(&client, &acme, &boreal).await["outdated"], false);
    client
        .patch(&format!("/api/applications/{boreal}"), edit)
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(saved(&client, &acme, &boreal).await["outdated"], true);

    let again = client.post(COMPARE, pair(&acme, &boreal)).await.json();
    assert_eq!(again["outdated"], false);
    // La date d'une analyse est arrondie à la seconde : on laisse passer le temps.
    sqlx::query("UPDATE offer_comparisons SET compared_at = compared_at - interval '2 seconds'")
        .execute(&pool)
        .await
        .unwrap();
    client
        .post_empty(&format!("/api/applications/{acme}/analyze"))
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(saved(&client, &acme, &boreal).await["outdated"], true);
    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["offer_comparisons"][0]["outdated"], true);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_change_made_while_the_ai_writes_is_not_missed(pool: PgPool) {
    for (sql, status, left) in [
        (
            "UPDATE applications SET salary = '60 k€', updated_at = now() WHERE company = 'Boréal'",
            StatusCode::OK,
            1,
        ),
        (
            "DELETE FROM applications WHERE company = 'Boréal'",
            StatusCode::NOT_FOUND,
            0,
        ),
    ] {
        let provider = Arc::new(RecordingProvider {
            meanwhile: Some((pool.clone(), sql)),
            ..RecordingProvider::default()
        });
        let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), provider);
        let (client, acme, boreal) = person(&app, &format!("{left}@example.com")).await;
        client.add_gemini_key().await;

        let written = client.post(COMPARE, pair(&acme, &boreal)).await;
        written.assert_status(status);
        if status == StatusCode::OK {
            assert_eq!(written.json()["outdated"], true);
        }
        assert_eq!(count(&pool).await, left);
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_ai_reads_the_wishes_and_both_offers(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;
    client
        .post_empty(&format!("/api/applications/{acme}/analyze"))
        .await
        .assert_status(StatusCode::OK);
    // La phrase cite une réalisation dont la note est peut-être devenue privée.
    sqlx::query(
        "UPDATE applications SET match_analysis = \
         jsonb_set(match_analysis, '{strengths}', '[\"Votre projet Neptune.\"]') \
         WHERE match_analysis IS NOT NULL",
    )
    .execute(&app.pool)
    .await
    .unwrap();
    client
        .post(
            "/api/skills",
            json!({ "name": "Kubernetes", "status": "acquired" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    client
        .post(
            "/api/notes",
            json!({
                "title": "Doutes", "content": "Je n'aime pas leur manager.",
                "kind": "application", "application_id": acme, "is_private": true
            }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    client
        .post(COMPARE, pair(&acme, &boreal))
        .await
        .assert_status(StatusCode::OK);

    let read = provider.read.lock().unwrap();
    for expected in [
        "Poste visé : Développeuse backend",
        "Contrats recherchés : CDI",
        "Localisation : Lyon",
        "Rust et Kubernetes.",
        "Rust (exigée, déjà acquise), Kubernetes (exigée, déjà acquise)",
        "Vous ferez du React.",
        "Salaire : non précisé",
    ] {
        assert!(read[0].contains(expected), "{expected}");
    }
    for absent in ["Alex", "Jeanne", "manager", "Neptune"] {
        assert!(!read[0].contains(absent), "{absent} should not be sent");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_pair_is_checked_before_looking_for_a_key(pool: PgPool) {
    let app = TestApp::with_ai(pool.clone(), test_config(&[("AI_DEMO_MODE", "false")]));
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    let unknown = Uuid::new_v4().to_string();

    for (body, field) in [
        (pair(&acme, &acme), "second_id"),
        (json!({ "second_id": boreal }), "first_id"),
        (json!({ "first_id": acme }), "second_id"),
        (pair(&acme, "boreal"), "second_id"),
    ] {
        let refused = client.post(COMPARE, body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"][field].is_string());
    }
    for (query, field) in [
        (format!("first={acme}&second={acme}"), "second"),
        (format!("second={boreal}"), "first"),
        (format!("first=&second={boreal}"), "first"),
    ] {
        let refused = client.get(&format!("{COMPARE}?{query}")).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"][field].is_string());
    }
    client
        .post(COMPARE, pair(&acme, &unknown))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    client
        .get(&format!("{COMPARE}?first={unknown}&second={acme}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);

    // Sans clé : rien n'est enregistré, et la page reste lisible.
    let refused = client.post(COMPARE, pair(&acme, &boreal)).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    assert_eq!(saved(&client, &acme, &boreal).await, Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_unusable_answer_keeps_the_previous_opinion(pool: PgPool) {
    let two_points = json!([
        { "topic": "Missions", "comment": "Proches.", "preferred": "none" },
        { "topic": "Lieu", "comment": "Le même.", "preferred": "none" }
    ]);
    let too_short = Arc::new(RecordingProvider {
        answer: Some(json!({
            "points": two_points, "preferred": "none", "questions": [], "summary": "Au choix."
        })),
        ..RecordingProvider::default()
    });
    let providers: [Arc<dyn AiProvider>; 2] = [too_short, Arc::new(FailingProvider)];
    for provider in providers {
        // Le premier avis vient du mode démo, le second d'une IA en défaut.
        let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), provider);
        let (client, acme, boreal) = person(&app, &format!("{}@example.com", Uuid::new_v4())).await;
        let before = client.post(COMPARE, pair(&acme, &boreal)).await.json();
        client.add_gemini_key().await;

        let failed = client.post(COMPARE, pair(&acme, &boreal)).await;
        failed.assert_status(StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(failed.error_code(), "AI_PROVIDER_ERROR");
        assert_eq!(saved(&client, &acme, &boreal).await, before);
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_opinion_stays_private_and_leaves_with_its_offers(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    let (other, theirs, _) = person(&app, "other@example.com").await;
    let comparison = client.post(COMPARE, pair(&acme, &boreal)).await.json();

    // Ni les candidatures d'un autre compte, ni une paire à cheval sur les deux.
    for (first, second) in [(&acme, &boreal), (&theirs, &boreal)] {
        other
            .get(&format!("{COMPARE}?first={first}&second={second}"))
            .await
            .assert_status(StatusCode::NOT_FOUND);
        other
            .post(COMPARE, pair(first, second))
            .await
            .assert_status(StatusCode::NOT_FOUND);
    }
    let visitor = app.client();
    visitor
        .get(&format!("{COMPARE}?first={acme}&second={boreal}"))
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    visitor
        .post(COMPARE, pair(&acme, &boreal))
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["offer_comparisons"], json!([comparison]));
    let theirs_too = other.get("/api/account/export").await.json();
    assert_eq!(theirs_too["offer_comparisons"], json!([]));

    client
        .delete(&format!("/api/applications/{boreal}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(count(&pool).await, 0, "deleted with one of its offers");

    let twin = add_offer(&client, json!({ "company": "Céleste", "job_title": "Dev" })).await;
    client
        .post(COMPARE, pair(&acme, &twin))
        .await
        .assert_status(StatusCode::OK);
    client
        .request(
            Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(count(&pool).await, 0, "deleted with the account");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_opinion_takes_room_and_a_full_account_gets_none(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), provider.clone());
    let (client, acme, boreal) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;
    let user_id: Uuid = sqlx::query_scalar("SELECT id FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    let before = storage::used_bytes(&pool, user_id).await.unwrap();
    client
        .post(COMPARE, pair(&acme, &boreal))
        .await
        .assert_status(StatusCode::OK);
    let used = storage::used_bytes(&pool, user_id).await.unwrap() - before;
    assert!((700..3_000).contains(&used), "{used}");

    sqlx::query(
        "INSERT INTO notes (id, user_id, title, content) \
         VALUES (gen_random_uuid(), $1, 'n', repeat('a', $2))",
    )
    .bind(user_id)
    .bind(storage::MAX_ACCOUNT_BYTES as i32)
    .execute(&pool)
    .await
    .unwrap();
    let refused = client.post(COMPARE, pair(&acme, &boreal)).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "CONFLICT");
    assert_eq!(
        provider.read.lock().unwrap().len(),
        1,
        "the AI is not called"
    );
}
