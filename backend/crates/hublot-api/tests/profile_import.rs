//! Import d'un CV : un profil proposé, jamais enregistré, quoi que contiennent
//! le fichier et la réponse de l'IA.

mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, FailingProvider, FormPart, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_api::gate::Gate;
use hublot_api::routes::CV_BODY_LIMIT;
use hublot_core::ai::cv_reading::MAX_CV_BYTES;
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::structured::{RequestPart, StructuredRequest};
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::Language;
use serde_json::{Value, json};
use sqlx::PgPool;

const IMPORT: &str = "/api/profile/import";
const PDF: &[u8] = b"%PDF-1.7\n% un CV\n%%EOF";

async fn import(client: &Client, file: &[u8]) -> TestResponse {
    client
        .post_multipart(IMPORT, &[FormPart::File("file", "application/pdf", file)])
        .await
}

/// PDF factice de `size` octets.
fn pdf_of(size: usize) -> Vec<u8> {
    let mut file = PDF.to_vec();
    file.resize(size, b' ');
    file
}

/// Gemini de test : retient les demandes reçues et donne toujours `answer`.
struct Reader {
    answer: Value,
    requests: Mutex<Vec<StructuredRequest>>,
}

impl Reader {
    fn new(answer: Value) -> Arc<Self> {
        Arc::new(Self {
            answer,
            requests: Mutex::new(Vec::new()),
        })
    }

    fn calls(&self) -> usize {
        self.requests.lock().unwrap().len()
    }
}

#[async_trait]
impl AiProvider for Reader {
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        self.requests.lock().unwrap().push(request.clone());
        Ok(self.answer.clone())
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

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_cv_gives_a_profile_to_review_and_saves_nothing(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let before = client.get("/api/profile").await.json();

    let response = import(&client, PDF).await;
    response.assert_status(StatusCode::OK);
    let mut draft = response.json();
    let mut fields: Vec<&String> = draft.as_object().unwrap().keys().collect();
    fields.sort();
    assert_eq!(
        fields,
        [
            "current_job",
            "education",
            "experience_level",
            "experiences",
            "location",
            "skills",
            "summary",
            "target_role"
        ]
    );
    assert_eq!(draft["experiences"].as_array().unwrap().len(), 3);
    assert_eq!(draft["experiences"][0]["end_date"], Value::Null);
    assert_eq!(import(&client, PDF).await.json(), draft, "deterministic");
    assert_eq!(client.get("/api/profile").await.json(), before);
    let export = client.get("/api/account/export").await;
    assert!(!String::from_utf8_lossy(&export.body).contains("Nordlys"));

    // Relu, puis enregistré par la personne.
    draft["situation"] = json!("employed");
    let saved = client.put("/api/profile", draft.clone()).await;
    saved.assert_status(StatusCode::OK);
    for (field, value) in draft.as_object().unwrap() {
        assert_eq!(&saved.json()[field], value, "{field}");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_ai_reads_the_file_itself_and_its_answer_is_made_safe(pool: PgPool) {
    let reader = Reader::new(json!({
        "target_role": "x".repeat(300),
        "experience_level": "guru",
        "location": 75,
        "skills": ["Rust", "rust", "\u{0}"],
        "experiences": [
            { "title": "Vendeuse", "start_date": "2019", "end_date": "un jour" },
            { "title": null, "company": "Sans intitulé" }
        ],
        "education": [{ "degree": "Bac", "year": 12 }],
        "summary": "Mon site : https://exemple.fr",
        "current_job": "aucun"
    }));
    let app = TestApp::with_key_provider(pool, test_config(&[]), reader.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    client.add_gemini_key().await;

    // Ni le nom ni le type annoncé ne comptent : seul le contenu.
    let response = client
        .post_multipart(
            IMPORT,
            &[
                FormPart::Text("note", "champ inconnu"),
                FormPart::File("file", "application/octet-stream", PDF),
            ],
        )
        .await;
    response.assert_status(StatusCode::OK);
    let draft = response.json();
    assert_eq!(
        draft,
        json!({
            "target_role": "x".repeat(200),
            "experience_level": null,
            "location": null,
            "skills": ["Rust"],
            "experiences": [{
                "title": "Vendeuse", "company": null, "start_date": "2019-01",
                "end_date": null, "description": null
            }],
            "education": [{ "degree": "Bac", "school": null, "start_year": null, "year": null }],
            "summary": "Mon site :",
            "current_job": null
        })
    );
    client
        .put("/api/profile", draft)
        .await
        .assert_status(StatusCode::OK);

    let requests = reader.requests.lock().unwrap();
    assert_eq!(requests.len(), 1);
    assert!(
        matches!(&requests[0].parts[0], RequestPart::File { mime_type: "application/pdf", bytes } if bytes == PDF)
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_a_pdf_reaches_the_ai(pool: PgPool) {
    let reader = Reader::new(Value::Null);
    let app = TestApp::with_key_provider(pool, test_config(&[]), reader.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    client.add_gemini_key().await;

    let word = b"PK\x03\x04 cv.docx".as_slice();
    for (sent, response) in [
        ("a Word file", import(&client, word).await),
        ("an empty file", import(&client, b"").await),
        ("no file", client.post_multipart(IMPORT, &[]).await),
        (
            "another field",
            client
                .post_multipart(IMPORT, &[FormPart::File("cv", "application/pdf", PDF)])
                .await,
        ),
        (
            "JSON",
            client.post(IMPORT, json!({ "file": "cv.pdf" })).await,
        ),
    ] {
        assert_eq!(response.status, StatusCode::UNPROCESSABLE_ENTITY, "{sent}");
        let message = response.json()["error"]["details"]["file"].to_string();
        assert!(message.contains("PDF"), "{sent}: {message}");
    }

    let too_heavy = import(&client, &pdf_of(MAX_CV_BYTES + 1)).await;
    too_heavy.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(too_heavy.error_code(), "PAYLOAD_TOO_LARGE");
    assert_eq!(reader.calls(), 0);

    import(&client, &pdf_of(MAX_CV_BYTES))
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(reader.calls(), 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_heavy_cv_is_read_to_the_end_before_the_413(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let file = pdf_of(MAX_CV_BYTES + 512 * 1024);
    assert!(file.len() < CV_BODY_LIMIT, "stays under the route limit");
    let response = app
        .post_multipart_over_tcp(
            &client,
            IMPORT,
            &[FormPart::File("file", "application/pdf", &file)],
        )
        .await;
    assert!(response.starts_with("HTTP/1.1 413"), "{response}");
    assert!(
        response.contains(r#""code":"PAYLOAD_TOO_LARGE""#),
        "{response}"
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_session_and_a_key_are_needed(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    import(&app.client(), PDF)
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let client = app.client();
    client.register("alex@example.com").await;
    let refused = import(&client, PDF).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    // Un mauvais fichier est signalé d'abord : la clé n'y changerait rien.
    import(&client, b"cv")
        .await
        .assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(client.get("/api/profile").await.json()["skills"], json!([]));

    client.add_gemini_key().await;
    import(&client, PDF).await.assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_import_stays_on_its_own_account(pool: PgPool) {
    let app = TestApp::new(pool);
    let (alex, sam) = (app.client(), app.client());
    alex.register("alex@example.com").await;
    sam.register("sam@example.com").await;
    let before = sam.get("/api/profile").await.json();

    let draft = import(&alex, PDF).await.json();
    alex.put("/api/profile", draft)
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(sam.get("/api/profile").await.json(), before);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_queue_or_a_google_outage_is_reported(pool: PgPool) {
    // Aucune place : comme si d'autres CV occupaient toute la file.
    let mut state = AppState::new(pool.clone(), test_config(&[]));
    state.cv_gate = Gate::new(0, Duration::from_millis(10));
    let client = TestApp::from_state(state, pool.clone()).client();
    client.register("alex@example.com").await;
    let busy = import(&client, PDF).await;
    busy.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(busy.error_code(), "RATE_LIMITED");

    let app = TestApp::with_key_provider(pool, test_config(&[]), Arc::new(FailingProvider));
    let client = app.client();
    client.register("sam@example.com").await;
    client.add_gemini_key().await;
    let outage = import(&client, PDF).await;
    outage.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(outage.error_code(), "AI_PROVIDER_ERROR");
}
