//! Simulations orales tour par tour, en mode démo : parcours complet (texte
//! et audio WAV), erreurs du contrat (409, 413, 415, 422), tour visé,
//! personnages, et voix de synthèse avec un fournisseur de test.

mod common;

use std::io::{Read, Write};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, FormPart, SESSION_COOKIE, TestApp, test_config, wav_16k_mono};
use hublot_api::routes::UPLOAD_BODY_LIMIT;
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::Language;
use hublot_core::interview::MAX_AUDIO_BYTES;
use hublot_core::interview::wav::wrap_pcm16_mono;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn start(client: &Client, body: Value) -> Value {
    let response = client.post("/api/mock-interviews", body).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

async fn answer_text(client: &Client, id: &str, index: i32, text: &str) -> Value {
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

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn full_journey_with_text_and_audio_answers(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let started = start(&client, json!({ "kind": "hr", "question_count": 3 })).await;
    let interview = &started["interview"];
    assert_eq!(interview["status"], "in_progress");
    assert_eq!(interview["current_index"], 0);
    assert_eq!(interview["difficulty"], "standard");
    assert_eq!(interview["language"], "fr");
    assert_eq!(interview["target_round"], 1);
    assert_eq!(interview["question_count"], 3);
    assert_eq!(interview["overall_score"], Value::Null);
    assert_eq!(interview["ended_at"], Value::Null);
    assert_eq!(
        interview["interviewer"],
        json!({ "name": "Claire", "role": "Chargée de recrutement" })
    );
    let first = &started["turn"];
    assert_eq!(first["index"], 0);
    assert!(
        first["question_text"]
            .as_str()
            .unwrap()
            .contains("Alex Martin")
    );
    // Mode démo : pas d'audio, le navigateur lira la question.
    assert_eq!(first["question_audio"], Value::Null);
    assert_eq!(first["answer_transcript"], Value::Null);
    assert_eq!(first["answer_mode"], Value::Null);
    let id = interview["id"].as_str().unwrap().to_owned();

    // Réponse 1 : au clavier.
    let reply = answer_text(
        &client,
        &id,
        0,
        "Je suis développeur backend, passionné par Rust. Par exemple, j'ai réduit de 40 % le temps de réponse d'une API.",
    )
    .await;
    assert_eq!(reply["is_last"], false);
    assert_eq!(reply["answered_turn"]["answer_mode"], "text");
    assert!(
        reply["answered_turn"]["answer_transcript"]
            .as_str()
            .unwrap()
            .starts_with("Je suis développeur")
    );
    assert_eq!(reply["next_turn"]["index"], 1);
    assert_eq!(reply["next_turn"]["question_audio"], Value::Null);

    // Réponse 2 : à l'oral, avec un petit WAV généré dans le test.
    let wav = wav_16k_mono(1_500);
    let response = client
        .post_multipart(
            &format!("/api/mock-interviews/{id}/answer"),
            &[
                FormPart::Text("index", "1"),
                FormPart::File("audio", "audio/wav", &wav),
            ],
        )
        .await;
    response.assert_status(StatusCode::OK);
    let reply = response.json();
    assert_eq!(reply["answered_turn"]["answer_mode"], "voice");
    assert_eq!(
        reply["answered_turn"]["answer_transcript"],
        "[Transcription simulée en mode démo]"
    );
    assert_eq!(reply["answered_turn"]["answer_duration_ms"], 1_500);
    assert_eq!(reply["next_turn"]["index"], 2);

    // Réponse 3 : la dernière.
    let reply = answer_text(&client, &id, 2, "Oui : quelle est la taille de l'équipe ?").await;
    assert_eq!(reply["is_last"], true);
    assert_eq!(reply["next_turn"], Value::Null);

    let detail = client.get(&format!("/api/mock-interviews/{id}")).await;
    detail.assert_status(StatusCode::OK);
    let detail = detail.json();
    assert_eq!(detail["current_index"], 3);
    assert_eq!(detail["evaluation"], Value::Null);
    let turns = detail["turns"].as_array().unwrap();
    assert_eq!(turns.len(), 3);
    assert!(turns.iter().all(|t| t["question_audio"].is_null()));
    assert!(turns.iter().all(|t| t["answer_transcript"].is_string()));

    // Fin : évaluation avec la grille RH et un score calculé par le backend.
    let finished = client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await;
    finished.assert_status(StatusCode::OK);
    let finished = finished.json();
    let evaluation = &finished["evaluation"];
    let score = evaluation["overall_score"].as_i64().unwrap();
    assert!((0..=100).contains(&score));
    assert_eq!(finished["interview"]["overall_score"], score);
    assert_eq!(finished["interview"]["status"], "completed");
    assert!(
        finished["interview"]["ended_at"]
            .as_str()
            .unwrap()
            .ends_with('Z')
    );
    let keys: Vec<&str> = evaluation["criteria"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["key"].as_str().unwrap())
        .collect();
    assert_eq!(
        keys,
        vec![
            "structure",
            "relevance",
            "concrete_examples",
            "clarity",
            "motivation_fit"
        ]
    );
    let mean = evaluation["criteria"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["score"].as_f64().unwrap())
        .sum::<f64>()
        / 5.0;
    assert_eq!(score, mean.round() as i64);
    let expected_verdict = match score {
        80.. => "Prêt pour le jour J",
        65..=79 => "Prêt, avec quelques ajustements",
        50..=64 => "Encore un peu d'entraînement",
        _ => "À retravailler en priorité",
    };
    assert_eq!(evaluation["verdict"], expected_verdict);
    assert_eq!(evaluation["per_question"].as_array().unwrap().len(), 3);
    assert_eq!(
        evaluation["criteria"][0]["label"],
        "Structure (méthode STAR)"
    );

    // L'évaluation est relue avec le détail.
    let detail = client
        .get(&format!("/api/mock-interviews/{id}"))
        .await
        .json();
    assert_eq!(&detail["evaluation"], evaluation);

    // Terminée : plus de réponse ni de nouvelle fin possible.
    let late = client
        .post_multipart(
            &format!("/api/mock-interviews/{id}/answer"),
            &[
                FormPart::Text("index", "3"),
                FormPart::Text("text", "Trop tard"),
            ],
        )
        .await;
    late.assert_status(StatusCode::CONFLICT);
    assert_eq!(late.error_code(), "INTERVIEW_FINISHED");
    client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .assert_status(StatusCode::CONFLICT);

    // Listes et tableau de bord.
    assert_eq!(client.get("/api/mock-interviews").await.json()["total"], 1);
    assert_eq!(
        client
            .get("/api/mock-interviews?status=completed")
            .await
            .json()["total"],
        1
    );
    assert_eq!(
        client
            .get("/api/mock-interviews?status=in_progress")
            .await
            .json()["total"],
        0
    );
    assert_eq!(
        client.get("/api/dashboard").await.json()["last_mock_interview"]["id"],
        id.as_str()
    );

    client
        .delete(&format!("/api/mock-interviews/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .get(&format!("/api/mock-interviews/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn audio_must_be_a_16khz_mono_wav_within_the_size_limit(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let started = start(&client, json!({ "kind": "technical" })).await;
    let path = format!(
        "/api/mock-interviews/{}/answer",
        started["interview"]["id"].as_str().unwrap()
    );

    let mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x00 not a wav file";
    let response = client
        .post_multipart(
            &path,
            &[
                FormPart::Text("index", "0"),
                FormPart::File("audio", "audio/mpeg", mp3),
            ],
        )
        .await;
    response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    assert_eq!(response.error_code(), "UNSUPPORTED_MEDIA");

    let wrong_rate = wrap_pcm16_mono(&[0u8; 4_410], 44_100);
    client
        .post_multipart(
            &path,
            &[
                FormPart::Text("index", "0"),
                FormPart::File("audio", "audio/wav", &wrong_rate),
            ],
        )
        .await
        .assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);

    let too_big = vec![0u8; MAX_AUDIO_BYTES + 1];
    let response = client
        .post_multipart(
            &path,
            &[
                FormPart::Text("index", "0"),
                FormPart::File("audio", "audio/wav", &too_big),
            ],
        )
        .await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(response.error_code(), "PAYLOAD_TOO_LARGE");

    // Rien n'a été enregistré : la question 0 attend toujours sa réponse.
    let detail = client
        .get(&format!(
            "/api/mock-interviews/{}",
            started["interview"]["id"].as_str().unwrap()
        ))
        .await
        .json();
    assert_eq!(detail["current_index"], 0);
    assert_eq!(detail["turns"][0]["answer_transcript"], Value::Null);
}

/// Sur un vrai port TCP : un audio trop lourd est lu jusqu'au bout avant le
/// `413`. Si le serveur répondait en plein envoi, il fermerait la connexion
/// pendant que le client écrit encore : l'écriture échouerait ici, comme elle
/// échoue pour un proxy (Vite, nginx, cloudflared), qui renvoie alors un `502`
/// vide au navigateur au lieu de l'erreur du contrat.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn oversized_audio_is_read_to_the_end_before_the_413(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let token = client.session_token().expect("session cookie");
    let started = start(&client, json!({ "kind": "hr" })).await;
    let id = started["interview"]["id"].as_str().unwrap().to_owned();

    // Petits tampons TCP des deux côtés : sinon le noyau absorbe la fin de
    // l'envoi et masquerait une réponse donnée avant la fin de la lecture.
    let server_socket = tokio::net::TcpSocket::new_v4().unwrap();
    server_socket.set_recv_buffer_size(8 * 1024).unwrap();
    server_socket.bind("127.0.0.1:0".parse().unwrap()).unwrap();
    let listener = server_socket.listen(16).unwrap();
    let address = listener.local_addr().unwrap();
    let router = app.router.clone();
    let server = tokio::spawn(async move { axum::serve(listener, router).await });
    let client_socket = tokio::net::TcpSocket::new_v4().unwrap();
    client_socket.set_send_buffer_size(8 * 1024).unwrap();
    let stream = client_socket
        .connect(address)
        .await
        .unwrap()
        .into_std()
        .unwrap();
    stream.set_nonblocking(false).unwrap();

    const BOUNDARY: &str = "hublot-tcp-boundary-0e7f";
    let mut body = format!(
        "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"index\"\r\n\r\n0\r\n\
         --{BOUNDARY}\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"answer.wav\"\r\n\
         Content-Type: audio/wav\r\n\r\n"
    )
    .into_bytes();
    body.resize(body.len() + MAX_AUDIO_BYTES + 1024 * 1024, 0);
    body.extend_from_slice(format!("\r\n--{BOUNDARY}--\r\n").as_bytes());
    assert!(
        body.len() < UPLOAD_BODY_LIMIT,
        "stays under the route limit"
    );
    let head = format!(
        "POST /api/mock-interviews/{id}/answer HTTP/1.1\r\nHost: {address}\r\n\
         Cookie: {SESSION_COOKIE}={token}\r\n\
         Content-Type: multipart/form-data; boundary={BOUNDARY}\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );

    let response = tokio::task::spawn_blocking(move || -> std::io::Result<String> {
        let mut stream = stream;
        stream.set_read_timeout(Some(Duration::from_secs(30)))?;
        stream.write_all(head.as_bytes())?;
        stream.write_all(&body)?;
        let mut response = Vec::new();
        stream.read_to_end(&mut response)?;
        Ok(String::from_utf8_lossy(&response).into_owned())
    })
    .await
    .unwrap()
    .expect("the server reads the whole upload before answering");
    server.abort();

    assert!(response.starts_with("HTTP/1.1 413"), "{response}");
    assert!(
        response.contains(r#""code":"PAYLOAD_TOO_LARGE""#),
        "{response}"
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn invalid_answers_are_rejected(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let started = start(&client, json!({ "kind": "hr" })).await;
    let path = format!(
        "/api/mock-interviews/{}/answer",
        started["interview"]["id"].as_str().unwrap()
    );

    let wrong_index = client
        .post_multipart(
            &path,
            &[
                FormPart::Text("index", "2"),
                FormPart::Text("text", "Bonjour"),
            ],
        )
        .await;
    wrong_index.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(wrong_index.json()["error"]["details"]["index"].is_string());

    let empty = client
        .post_multipart(&path, &[FormPart::Text("index", "0")])
        .await;
    empty.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(empty.json()["error"]["details"]["audio"].is_string());

    let wav = wav_16k_mono(200);
    let both = client
        .post_multipart(
            &path,
            &[
                FormPart::Text("index", "0"),
                FormPart::Text("text", "Bonjour"),
                FormPart::File("audio", "audio/wav", &wav),
            ],
        )
        .await;
    both.assert_status(StatusCode::UNPROCESSABLE_ENTITY);

    let json_body = client
        .post(&path, json!({ "index": 0, "text": "Bonjour" }))
        .await;
    json_body.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(json_body.json()["error"]["details"]["body"].is_string());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn finishing_without_answers_abandons(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let started = start(&client, json!({ "kind": "mixed", "difficulty": "easy" })).await;
    let id = started["interview"]["id"].as_str().unwrap();

    let finished = client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await;
    finished.assert_status(StatusCode::OK);
    let finished = finished.json();
    assert_eq!(finished["interview"]["status"], "abandoned");
    assert_eq!(finished["evaluation"], Value::Null);
    assert_eq!(finished["interview"]["overall_score"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn early_finish_evaluates_answered_questions_only(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let started = start(
        &client,
        json!({ "kind": "salary_negotiation", "question_count": 5 }),
    )
    .await;
    let id = started["interview"]["id"].as_str().unwrap();
    assert_eq!(started["interview"]["interviewer"]["name"], "Isabelle");

    answer_text(
        &client,
        id,
        0,
        "Je demande 8 % : j'ai livré trois projets majeurs cette année.",
    )
    .await;
    let finished = client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .json();
    assert_eq!(finished["interview"]["status"], "completed");
    let evaluation = &finished["evaluation"];
    assert_eq!(evaluation["per_question"].as_array().unwrap().len(), 1);
    let keys: Vec<&str> = evaluation["criteria"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["key"].as_str().unwrap())
        .collect();
    assert_eq!(
        keys,
        vec!["clarity", "relevance", "negotiation", "concrete_examples"]
    );
    // La question restée sans réponse a été retirée de l'historique.
    let detail = client
        .get(&format!("/api/mock-interviews/{id}"))
        .await
        .json();
    assert_eq!(detail["turns"].as_array().unwrap().len(), 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn target_round_follows_real_interviews(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let application = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev Rust" }),
        )
        .await
        .json();
    for round in [1, 2] {
        client
            .post(
                "/api/real-interviews",
                json!({ "application_id": application["id"], "date": "2026-11-20", "round_number": round, "kind": "hr" }),
            )
            .await
            .assert_status(StatusCode::CREATED);
    }
    let started = start(
        &client,
        json!({ "kind": "hr", "application_id": application["id"] }),
    )
    .await;
    assert_eq!(started["interview"]["target_round"], 3);
    assert_eq!(started["interview"]["application_id"], application["id"]);
    assert!(
        started["turn"]["question_text"]
            .as_str()
            .unwrap()
            .contains("tour 3")
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn creation_is_validated_and_isolated(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = app.client();
    alice.register("alice@example.com").await;
    let bob = app.client();
    bob.register("bob@example.com").await;

    let invalid = alice
        .post("/api/mock-interviews", json!({ "question_count": 2 }))
        .await;
    invalid.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = invalid.json()["error"]["details"].clone();
    assert!(details["kind"].is_string());
    assert!(details["question_count"].is_string());

    let application = alice
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    bob.post(
        "/api/mock-interviews",
        json!({ "kind": "hr", "application_id": application["id"] }),
    )
    .await
    .assert_status(StatusCode::UNPROCESSABLE_ENTITY);

    let started = start(&alice, json!({ "kind": "annual_review", "language": "en" })).await;
    assert_eq!(
        started["interview"]["interviewer"],
        json!({ "name": "Marc", "role": "Manager" })
    );
    assert!(
        started["turn"]["question_text"]
            .as_str()
            .unwrap()
            .starts_with("Hello")
    );
    let id = started["interview"]["id"].as_str().unwrap();
    bob.get(&format!("/api/mock-interviews/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    bob.post_multipart(
        &format!("/api/mock-interviews/{id}/answer"),
        &[
            FormPart::Text("index", "0"),
            FormPart::Text("text", "Bonjour"),
        ],
    )
    .await
    .assert_status(StatusCode::NOT_FOUND);
    bob.post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn hard_difficulty_follows_up_on_vague_answers(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let started = start(
        &client,
        json!({ "kind": "technical", "difficulty": "hard" }),
    )
    .await;
    let id = started["interview"]["id"].as_str().unwrap();
    let reply = answer_text(&client, id, 0, "C'était bien.").await;
    assert!(
        reply["next_turn"]["question_text"]
            .as_str()
            .unwrap()
            .contains("plus précis")
    );
}

/// Fournisseur de test qui produit une vraie voix (fichier WAV).
struct VoiceProvider;

#[async_trait]
impl AiProvider for VoiceProvider {
    async fn analyze_offer(
        &self,
        r: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        MockProvider.analyze_offer(r).await
    }
    async fn extract_stories(
        &self,
        r: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        MockProvider.extract_stories(r).await
    }
    async fn interview_next(
        &self,
        r: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        MockProvider.interview_next(r).await
    }
    async fn evaluate_interview(
        &self,
        r: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        MockProvider.evaluate_interview(r).await
    }
    async fn synthesize_speech(
        &self,
        _: &str,
        voice: &str,
        _: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        if voice == "Aoede" {
            Ok(Some(wrap_pcm16_mono(&[0u8; 480], 24_000)))
        } else {
            // Panne de la synthèse vocale : ne doit pas faire échouer la requête.
            Err(AiError::Provider("tts outage".to_owned()))
        }
    }
    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn question_audio_is_a_base64_wav_or_null_when_tts_fails(pool: PgPool) {
    let app = TestApp::with_key_provider(pool, test_config(&[]), Arc::new(VoiceProvider));
    let client = app.client();
    client.register("alex@example.com").await;
    client.add_gemini_key().await;

    // RH (voix « Aoede ») : l'audio est un WAV encodé en base64.
    let started = start(&client, json!({ "kind": "hr" })).await;
    let audio = &started["turn"]["question_audio"];
    assert_eq!(audio["mime_type"], "audio/wav");
    assert!(audio["base64"].as_str().unwrap().starts_with("UklGR"));
    let id = started["interview"]["id"].as_str().unwrap();
    let reply = answer_text(&client, id, 0, "Ma réponse détaillée avec un exemple.").await;
    assert!(reply["next_turn"]["question_audio"]["base64"].is_string());
    // Ailleurs que dans ces deux réponses, question_audio vaut toujours null.
    let detail = client
        .get(&format!("/api/mock-interviews/{id}"))
        .await
        .json();
    assert!(
        detail["turns"]
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["question_audio"].is_null())
    );

    // Technique (autre voix, synthèse en panne) : pas d'erreur, audio null.
    let started = start(&client, json!({ "kind": "technical" })).await;
    assert_eq!(started["turn"]["question_audio"], Value::Null);
}
