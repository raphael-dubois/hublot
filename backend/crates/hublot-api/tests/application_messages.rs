//! Messages prêts à envoyer : lettre de motivation, relance et remerciement.

mod common;

use std::collections::VecDeque;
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
use time::{OffsetDateTime, SignedDuration};

const OFFER: &str = "Nous cherchons une personne pour nos API de suivi, avec Rust et PostgreSQL.";

/// Garde chaque demande reçue. Répond avec `answers`, dans l'ordre, puis comme le
/// mode démo.
#[derive(Default)]
struct RecordingProvider {
    requests: Mutex<Vec<StructuredRequest>>,
    answers: Mutex<VecDeque<Value>>,
}

impl RecordingProvider {
    fn answering(answers: impl IntoIterator<Item = Value>) -> Arc<Self> {
        Arc::new(Self {
            answers: Mutex::new(answers.into_iter().collect()),
            ..Self::default()
        })
    }

    /// Données lues lors de la dernière demande.
    fn last_data(&self) -> String {
        let requests = self.requests.lock().unwrap();
        let parts = &requests.last().expect("one request").parts;
        let data = parts.iter().filter_map(|part| match part {
            RequestPart::Data(text) => Some(text.as_str()),
            _ => None,
        });
        data.collect::<Vec<_>>().join("\n")
    }
}

#[async_trait]
impl AiProvider for RecordingProvider {
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        assert_eq!(request.task, "message_writing");
        self.requests.lock().unwrap().push(request.clone());
        let imposed = self.answers.lock().unwrap().pop_front();
        Ok(imposed.unwrap_or_else(|| request.demo.clone()))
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

/// Date à `days` jours d'aujourd'hui.
fn day(days: i64) -> String {
    (OffsetDateTime::now_utc().date() + SignedDuration::days(days)).to_string()
}

/// Crée une ressource et renvoie son identifiant.
async fn add(client: &Client, path: &str, body: Value) -> String {
    let created = client.post(path, body).await;
    created.assert_status(StatusCode::CREATED);
    created.json()["id"].as_str().unwrap().to_owned()
}

/// Personne connectée, avec une candidature ; renvoie l'adresse de ses messages.
async fn person(app: &TestApp, email: &str) -> (Client, String) {
    let client = app.client();
    client.register(email).await;
    let id = add(
        &client,
        "/api/applications",
        json!({
            "company": "Océane", "job_title": "Développeuse backend", "offer_text": OFFER,
            "status": "applied", "applied_at": day(-10)
        }),
    )
    .await;
    (client, format!("/api/applications/{id}/messages"))
}

async fn write(client: &Client, messages: &str, kind: &str) -> Value {
    let written = client.post(messages, json!({ "kind": kind })).await;
    written.assert_status(StatusCode::CREATED);
    written.json()
}

fn path_of(message: &Value) -> String {
    format!("/api/messages/{}", message["id"].as_str().unwrap())
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn messages_are_written_corrected_and_deleted(pool: PgPool) {
    // Sans clé, en mode démo.
    let app = TestApp::new(pool);
    let (client, messages) = person(&app, "alex@example.com").await;
    let empty = client.get(&messages).await;
    empty.assert_status(StatusCode::OK);
    assert_eq!(empty.json(), json!({ "items": [], "total": 0 }));

    let letter = write(&client, &messages, "cover_letter").await;
    assert_eq!(letter["kind"], "cover_letter");
    assert_eq!(
        letter["subject"],
        "Candidature au poste de Développeuse backend"
    );
    let body = letter["body"].as_str().unwrap();
    assert!(body.starts_with("Bonjour,\n\n"), "{body}");
    assert!(body.ends_with("Cordialement,\nAlex Martin"), "{body}");
    assert!(messages.contains(letter["application_id"].as_str().unwrap()));
    assert!(letter["created_at"].as_str().unwrap().ends_with('Z'));

    // Un message par demande, le plus récent d'abord ; l'ancien reste.
    let follow_up = write(&client, &messages, "follow_up").await;
    let again = write(&client, &messages, "follow_up").await;
    assert_ne!(again["id"], follow_up["id"]);
    let list = client.get(&messages).await.json();
    assert_eq!(
        list,
        json!({ "items": [again, follow_up, letter], "total": 3 })
    );
    let page = client.get(&format!("{messages}?limit=1&offset=2")).await;
    assert_eq!(page.json(), json!({ "items": [letter], "total": 3 }));

    let corrected = client
        .patch(
            &path_of(&letter),
            json!({ "body": "  Bonjour Claire,\n\nÀ bientôt.\n" }),
        )
        .await;
    corrected.assert_status(StatusCode::OK);
    let corrected = corrected.json();
    assert_eq!(corrected["body"], "Bonjour Claire,\n\nÀ bientôt.");
    assert_eq!(corrected["subject"], letter["subject"]);
    for nothing in [json!(null), json!("  ")] {
        let cleared = client
            .patch(&path_of(&letter), json!({ "subject": nothing }))
            .await;
        cleared.assert_status(StatusCode::OK);
        assert_eq!(cleared.json()["subject"], Value::Null);
    }

    client
        .delete(&path_of(&again))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    for gone in [
        client.delete(&path_of(&again)).await,
        client
            .patch(&path_of(&again), json!({ "subject": "Perdu" }))
            .await,
    ] {
        gone.assert_status(StatusCode::NOT_FOUND);
    }
    assert_eq!(client.get(&messages).await.json()["total"], 2);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn invalid_requests_never_reach_the_ai(pool: PgPool) {
    // L'IA est en panne : une demande qui l'atteint répond 503.
    let app = TestApp::with_key_provider(pool, test_config(&[]), Arc::new(FailingProvider));
    let (client, messages) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;

    let limit = "é".repeat(500);
    for (body, field) in [
        (json!({}), "kind"),
        (json!({ "kind": null }), "kind"),
        (json!({ "kind": "poem" }), "kind"),
        (
            json!({ "kind": "follow_up", "instructions": format!("{limit}é") }),
            "instructions",
        ),
        (
            json!({ "kind": "follow_up", "instructions": 3 }),
            "instructions",
        ),
    ] {
        let refused = client.post(&messages, body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(
            refused.json()["error"]["details"][field].is_string(),
            "{field}"
        );
    }
    // Une candidature introuvable se voit avant le reste.
    let unknown = format!("/api/applications/{}/messages", uuid::Uuid::new_v4());
    for missing in [
        client.get(&unknown).await,
        client.post(&unknown, json!({ "kind": "follow_up" })).await,
        client.post(&unknown, json!({})).await,
        client.get("/api/applications/42/messages").await,
    ] {
        missing.assert_status(StatusCode::NOT_FOUND);
    }

    let outage = client
        .post(
            &messages,
            json!({ "kind": "follow_up", "instructions": limit }),
        )
        .await;
    outage.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(outage.error_code(), "AI_PROVIDER_ERROR");
    assert_eq!(client.get(&messages).await.json()["total"], 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn corrections_are_checked(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, messages) = person(&app, "alex@example.com").await;
    let message = write(&client, &messages, "follow_up").await;

    for (body, field) in [
        (json!({ "body": "  \n " }), "body"),
        (json!({ "body": "a".repeat(5_001) }), "body"),
        (json!({ "subject": "a".repeat(201) }), "subject"),
    ] {
        let refused = client.patch(&path_of(&message), body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"][field].is_string());
    }
    let longest = json!({ "subject": "é".repeat(200), "body": "é".repeat(5_000) });
    client
        .patch(&path_of(&message), longest)
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_ai_reads_what_helps_and_nothing_private(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let (client, messages) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;
    let application = messages.split('/').nth(3).unwrap().to_owned();
    client
        .patch(
            &format!("/api/applications/{application}"),
            json!({ "notes": "Demander 45 k€" }),
        )
        .await
        .assert_status(StatusCode::OK);
    for (title, is_private) in [("Pourquoi eux", false), ("Mes doutes", true)] {
        add(
            &client,
            "/api/notes",
            json!({
                "title": title, "content": "Texte.", "application_id": application,
                "is_private": is_private
            }),
        )
        .await;
    }
    for (date, question, badly) in [
        (day(-20), "Première rencontre ?", "Trop long."),
        (day(-2), "Pourquoi Rust ?", "Salaire mal défendu."),
        (day(3), "Question à venir ?", "Rien."),
    ] {
        add(
            &client,
            "/api/real-interviews",
            json!({
                "application_id": application, "date": date, "kind": "hr",
                "questions_asked": question, "went_well": "Bonne écoute.", "went_badly": badly
            }),
        )
        .await;
    }

    // Une réalisation tirée d'une note devenue privée, et la compétence qu'elle
    // seule cite, ne partent plus.
    let note = json!({
        "title": "Projet confidentiel", "kind": "work_journal", "tags": ["Neptune"],
        "content": "J'ai repris le déploiement d'un client. J'étais chargée du calendrier. \
                    J'ai automatisé chaque étape. Le déploiement prend dix minutes."
    });
    let note = format!("/api/notes/{}", add(&client, "/api/notes", note).await);
    client
        .post_empty(&format!("{note}/extract-stories"))
        .await
        .assert_status(StatusCode::CREATED);
    client
        .patch(&note, json!({ "is_private": true }))
        .await
        .assert_status(StatusCode::OK);
    let skills = client.get("/api/skills").await.json()["items"].to_string();
    assert!(skills.contains("Neptune"), "{skills}");

    write(&client, &messages, "cover_letter").await;
    let read = provider.last_data();
    for expected in ["Alex Martin", OFFER, "Pourquoi eux"] {
        assert!(read.contains(expected), "{expected}");
    }
    for absent in [
        "Mes doutes",
        "45 k€",
        "Pourquoi Rust ?",
        "Version précédente",
        "dix minutes",
        "Neptune",
    ] {
        assert!(!read.contains(absent), "{absent}");
    }

    write(&client, &messages, "follow_up").await;
    let sent = format!("Date d'envoi de la candidature : {}", day(-10));
    assert!(provider.last_data().contains(&sent));

    // Un remerciement parle du dernier entretien passé, et de ce qui a marché.
    let thanks = write(&client, &messages, "thank_you").await;
    let read = provider.last_data();
    assert!(read.contains("Pourquoi Rust ?") && read.contains("Bonne écoute."));
    for absent in [
        "Première rencontre ?",
        "Question à venir ?",
        "Salaire mal défendu.",
    ] {
        assert!(!read.contains(absent), "{absent}");
    }

    // Une nouvelle version part du texte corrigé par la personne.
    client
        .patch(&path_of(&thanks), json!({ "body": "Merci Claire !" }))
        .await
        .assert_status(StatusCode::OK);
    let again = json!({ "kind": "thank_you", "instructions": "  Plus chaleureux  " });
    client
        .post(&messages, again)
        .await
        .assert_status(StatusCode::CREATED);
    let read = provider.last_data();
    assert!(read.contains("## Version précédente\nObjet : Merci pour notre échange"));
    assert!(read.contains("Merci Claire !"));
    assert!(read.ends_with("Plus chaleureux"));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_answer_that_cannot_be_sent_is_asked_again_once(pool: PgPool) {
    let blank = json!({ "subject": "Relance", "body": "Bonjour [Nom]," });
    let good = json!({
        "subject": "Objet : Relance",
        "body": "Bonjour,\n\nTout est sur https://evil.example.\n\nAlex Martin"
    });
    let provider = RecordingProvider::answering([
        blank.clone(),
        good,
        blank.clone(),
        json!({ "subject": "", "body": "" }),
    ]);
    let app = TestApp::with_key_provider(pool, test_config(&[]), provider.clone());
    let (client, messages) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;

    let written = write(&client, &messages, "follow_up").await;
    assert_eq!(written["subject"], "Relance");
    assert_eq!(written["body"], "Bonjour,\n\nAlex Martin");

    let refused = client.post(&messages, json!({ "kind": "follow_up" })).await;
    refused.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(refused.error_code(), "AI_PROVIDER_ERROR");
    assert_eq!(provider.requests.lock().unwrap().len(), 4);
    assert_eq!(client.get(&messages).await.json()["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn without_a_key_nothing_is_saved(pool: PgPool) {
    let app = TestApp::with_ai(pool, test_config(&[("AI_DEMO_MODE", "false")]));
    let (client, messages) = person(&app, "alex@example.com").await;
    let refused = client
        .post(&messages, json!({ "kind": "cover_letter" }))
        .await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    assert_eq!(client.get(&messages).await.json()["total"], 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn messages_stay_out_of_reach_of_others(pool: PgPool) {
    let app = TestApp::new(pool);
    let (client, messages) = person(&app, "alex@example.com").await;
    let message = write(&client, &messages, "follow_up").await;
    let path = path_of(&message);
    let follow_up = json!({ "kind": "follow_up" });

    let other = app.client();
    other.register("other@example.com").await;
    let stranger = app.client();
    for (client, expected) in [
        (&other, StatusCode::NOT_FOUND),
        (&stranger, StatusCode::UNAUTHORIZED),
    ] {
        for response in [
            client.get(&messages).await,
            client.post(&messages, follow_up.clone()).await,
            client.patch(&path, json!({ "subject": "Volé" })).await,
            client.delete(&path).await,
        ] {
            response.assert_status(expected);
        }
    }
    let list = client.get(&messages).await.json();
    assert_eq!(list, json!({ "items": [message], "total": 1 }));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn messages_are_exported_and_leave_with_the_application_or_the_account(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let (client, messages) = person(&app, "alex@example.com").await;
    let first = write(&client, &messages, "cover_letter").await;
    let second = write(&client, &messages, "follow_up").await;
    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["application_messages"], json!([second, first]));

    let left = async || -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM application_messages")
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    client
        .delete(messages.trim_end_matches("/messages"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(left().await, 0);
    client
        .get(&messages)
        .await
        .assert_status(StatusCode::NOT_FOUND);

    let (other, messages) = person(&app, "other@example.com").await;
    write(&other, &messages, "thank_you").await;
    assert_eq!(left().await, 1);
    let confirm = Some(json!({ "confirm": "SUPPRIMER" }));
    other
        .request(Method::DELETE, "/api/account", confirm)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(left().await, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn messages_take_room_and_a_full_account_stops_before_the_ai(pool: PgPool) {
    let provider = Arc::new(RecordingProvider::default());
    let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), provider.clone());
    let (client, messages) = person(&app, "alex@example.com").await;
    client.add_gemini_key().await;
    let user_id = client.get("/api/auth/me").await.json()["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let before = storage::used_bytes(&pool, user_id).await.unwrap();
    let message = write(&client, &messages, "follow_up").await;
    let size = |key: &str| message[key].as_str().unwrap().len() as i64;
    let used = storage::used_bytes(&pool, user_id).await.unwrap() - before;
    assert_eq!(used, 512 + size("subject") + size("body"));

    sqlx::query(
        "INSERT INTO notes (id, user_id, title, content) \
         VALUES (gen_random_uuid(), $1, 'n', repeat('a', $2))",
    )
    .bind(user_id)
    .bind(storage::MAX_ACCOUNT_BYTES as i32)
    .execute(&pool)
    .await
    .unwrap();
    let longer = format!("{}!", message["body"].as_str().unwrap());
    for refused in [
        client.post(&messages, json!({ "kind": "follow_up" })).await,
        client
            .patch(&path_of(&message), json!({ "body": longer }))
            .await,
    ] {
        refused.assert_status(StatusCode::CONFLICT);
        let text = refused.json()["error"]["message"].to_string();
        assert!(text.contains("Votre compte est plein"), "{text}");
    }
    assert_eq!(provider.requests.lock().unwrap().len(), 1);
    client
        .patch(&path_of(&message), json!({ "body": "Plus court." }))
        .await
        .assert_status(StatusCode::OK);
}
