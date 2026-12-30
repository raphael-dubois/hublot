//! Outils partagés par les tests d'intégration HTTP.
//!
//! Chaque test reçoit de `#[sqlx::test]` une base PostgreSQL neuve et migrée
//! (créée à partir de `DATABASE_URL`, puis supprimée à la fin). On construit
//! le routeur exactement comme `main.rs`, puis on lui envoie des requêtes en
//! mémoire avec `tower::ServiceExt::oneshot` : pas de port réseau ouvert.
//!
//! Un [`Client`] simule un navigateur : il garde le cookie de session reçu
//! et le renvoie à chaque requête. Deux clients = deux utilisateurs distincts.
#![allow(dead_code)]

pub mod agents;
pub mod delivery;
pub mod offers;

use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use axum::Router;
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use http_body_util::BodyExt;
use hublot_api::{AppState, Config, routes};
use hublot_core::ai::http::build_client;
use hublot_core::ai::mock::MockProvider;
use hublot_core::ai::service::{AiService, KeyedProviderFactory};
use hublot_core::ai::structured::StructuredRequest;
use hublot_core::ai::{
    AiError, AiProvider, AssistantRequest, DeltaSender, EvaluationDraft, EvaluationRequest,
    InterviewTurnReply, InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::crypto::SecretBox;
use hublot_core::domain::Language;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// Nom du cookie de session défini par le contrat.
pub const SESSION_COOKIE: &str = "hublot_session";

/// Configuration de test : mode démo IA (`APP_ENV=development`), LinkedIn
/// désactivé, sauf surcharge.
pub fn test_config(overrides: &[(&str, &str)]) -> Config {
    let mut values: HashMap<String, String> = HashMap::from([
        ("APP_ENV".to_owned(), "development".to_owned()),
        // Le pool est fourni par `#[sqlx::test]` : cette URL n'est pas utilisée.
        ("DATABASE_URL".to_owned(), "postgres://unused".to_owned()),
        (
            "FRONTEND_URL".to_owned(),
            "http://localhost:5173".to_owned(),
        ),
    ]);
    for (key, value) in overrides {
        values.insert((*key).to_owned(), (*value).to_owned());
    }
    Config::from_lookup(|key| values.get(key).cloned()).expect("valid test configuration")
}

/// Application de test : le routeur et la base qui va avec.
pub struct TestApp {
    pub router: Router,
    pub pool: PgPool,
}

impl TestApp {
    /// Application avec la configuration de test par défaut.
    pub fn new(pool: PgPool) -> Self {
        Self::with_config(pool, test_config(&[]))
    }

    /// Application avec une configuration personnalisée.
    pub fn with_config(pool: PgPool, config: Config) -> Self {
        Self::from_state(AppState::new(pool.clone(), config), pool)
    }

    /// Application construite à partir d'un état déjà préparé.
    pub fn from_state(state: AppState, pool: PgPool) -> Self {
        Self {
            router: routes::router(state),
            pool,
        }
    }

    /// Application avec un service IA de test, sans aucun appel réseau : les
    /// clés personnelles commençant par `AIza` sont acceptées, les autres
    /// refusées. Le mode démo suit la configuration (`AI_DEMO_MODE`).
    pub fn with_ai(pool: PgPool, config: Config) -> Self {
        let factory: KeyedProviderFactory =
            Arc::new(|key: String| Arc::new(KeyCheckingProvider { key }) as Arc<dyn AiProvider>);
        Self::with_factory(pool, config, factory)
    }

    /// Application où toute clé personnelle enregistrée mène à `provider`
    /// (voix de test, panne simulée…).
    pub fn with_key_provider(pool: PgPool, config: Config, provider: Arc<dyn AiProvider>) -> Self {
        let factory: KeyedProviderFactory = Arc::new(move |_key: String| provider.clone());
        Self::with_factory(pool, config, factory)
    }

    fn with_factory(pool: PgPool, config: Config, factory: KeyedProviderFactory) -> Self {
        let ai = AiService::new(
            config.ai_mock_mode(),
            factory,
            SecretBox::new(&config.encryption_key),
        );
        let state = AppState::with_ai(pool.clone(), config, ai, build_client());
        Self::from_state(state, pool)
    }

    /// Nouveau « navigateur » sans cookie.
    pub fn client(&self) -> Client {
        Client {
            router: self.router.clone(),
            session: Mutex::new(None),
        }
    }

    /// Envoie un formulaire sur un vrai port TCP, avec la session de `client`,
    /// et renvoie la réponse HTTP brute.
    ///
    /// Si le serveur répond en plein envoi, il ferme la connexion pendant que le
    /// client écrit encore : l'écriture échoue ici, comme elle échoue pour un
    /// proxy (Vite, nginx, cloudflared), qui renvoie alors un `502` vide au
    /// navigateur au lieu de l'erreur du contrat. Les requêtes en mémoire
    /// ([`Client::send`]) ne peuvent pas le voir.
    pub async fn post_multipart_over_tcp(
        &self,
        client: &Client,
        path: &str,
        parts: &[FormPart<'_>],
    ) -> String {
        // Petits tampons TCP des deux côtés : sinon le noyau absorbe la fin de
        // l'envoi et masquerait une réponse donnée avant la fin de la lecture.
        let server_socket = tokio::net::TcpSocket::new_v4().unwrap();
        server_socket.set_recv_buffer_size(8 * 1024).unwrap();
        server_socket.bind("127.0.0.1:0".parse().unwrap()).unwrap();
        let listener = server_socket.listen(16).unwrap();
        let address = listener.local_addr().unwrap();
        let router = self.router.clone();
        let server = tokio::spawn(async move { axum::serve(listener, router).await });
        let client_socket = tokio::net::TcpSocket::new_v4().unwrap();
        client_socket.set_send_buffer_size(8 * 1024).unwrap();
        let stream = client_socket.connect(address).await.unwrap();
        let mut stream = stream.into_std().unwrap();
        stream.set_nonblocking(false).unwrap();

        let token = client.session_token().expect("session cookie");
        let (content_type, body) = multipart_body(parts);
        let head = format!(
            "POST {path} HTTP/1.1\r\nHost: {address}\r\nCookie: {SESSION_COOKIE}={token}\r\n\
             Content-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        let response = tokio::task::spawn_blocking(move || -> std::io::Result<String> {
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
        response
    }
}

/// Fournisseur de test pour les clés personnelles : se comporte comme le
/// mode démo, mais refuse les clés qui ne commencent pas par `AIza`.
pub struct KeyCheckingProvider {
    pub key: String,
}

#[async_trait]
impl AiProvider for KeyCheckingProvider {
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
        text: &str,
        voice: &str,
        language: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        MockProvider.synthesize_speech(text, voice, language).await
    }

    async fn assistant_reply(
        &self,
        request: &AssistantRequest<'_>,
        deltas: &DeltaSender,
    ) -> Result<String, AiError> {
        MockProvider.assistant_reply(request, deltas).await
    }

    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        MockProvider.structured(request).await
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        if self.key.starts_with("AIza") {
            Ok(())
        } else {
            Err(AiError::KeyInvalid)
        }
    }
}

/// Clé Gemini de test, acceptée par [`KeyCheckingProvider`].
pub const TEST_GEMINI_KEY: &str = "AIzaSyTestKeyForHublot0000000000001234";

/// Fournisseur qui échoue toujours (panne de Google simulée).
pub struct FailingProvider;

#[async_trait]
impl AiProvider for FailingProvider {
    async fn analyze_offer(
        &self,
        _request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        Err(AiError::Provider("simulated outage".to_owned()))
    }

    async fn extract_stories(
        &self,
        _request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        Err(AiError::Provider("simulated outage".to_owned()))
    }

    async fn interview_next(
        &self,
        _request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        Err(AiError::Provider("simulated outage".to_owned()))
    }

    async fn evaluate_interview(
        &self,
        _request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        Err(AiError::Provider("simulated outage".to_owned()))
    }

    async fn synthesize_speech(
        &self,
        _text: &str,
        _voice: &str,
        _language: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        Err(AiError::Provider("simulated outage".to_owned()))
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }
}

/// Réponse lue entièrement en mémoire.
#[derive(Debug)]
pub struct TestResponse {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Bytes,
}

impl TestResponse {
    /// Corps JSON (panique si le corps n'est pas du JSON).
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|err| {
            panic!(
                "body is not JSON ({err}): {}",
                String::from_utf8_lossy(&self.body)
            )
        })
    }

    /// `error.code` d'une réponse d'erreur.
    pub fn error_code(&self) -> String {
        self.json()["error"]["code"]
            .as_str()
            .unwrap_or_default()
            .to_owned()
    }

    /// Vérifie le statut et affiche le corps en cas d'échec (diagnostic rapide).
    #[track_caller]
    pub fn assert_status(&self, expected: StatusCode) -> &Self {
        assert_eq!(
            self.status,
            expected,
            "unexpected status, body: {}",
            String::from_utf8_lossy(&self.body)
        );
        self
    }
}

/// Client HTTP en mémoire qui conserve le cookie de session.
pub struct Client {
    router: Router,
    session: Mutex<Option<String>>,
}

impl Client {
    /// Envoie une requête brute et met à jour le cookie de session.
    pub async fn send(&self, mut request: Request<Body>) -> TestResponse {
        if let Some(token) = self.session.lock().unwrap().clone() {
            // Ajoute le cookie de session aux cookies déjà fournis par le test.
            let cookies = match request.headers().get(header::COOKIE) {
                Some(existing) => {
                    format!("{}; {SESSION_COOKIE}={token}", existing.to_str().unwrap())
                }
                None => format!("{SESSION_COOKIE}={token}"),
            };
            request
                .headers_mut()
                .insert(header::COOKIE, cookies.parse().unwrap());
        }
        let response = self.router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let headers = response.headers().clone();
        let body = response.into_body().collect().await.unwrap().to_bytes();
        self.update_session(&headers);
        TestResponse {
            status,
            headers,
            body,
        }
    }

    /// Requête avec un corps JSON facultatif.
    pub async fn request(&self, method: Method, path: &str, body: Option<Value>) -> TestResponse {
        let builder = Request::builder().method(method).uri(path);
        let request = match body {
            Some(value) => builder
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(value.to_string()))
                .unwrap(),
            None => builder.body(Body::empty()).unwrap(),
        };
        self.send(request).await
    }

    pub async fn get(&self, path: &str) -> TestResponse {
        self.request(Method::GET, path, None).await
    }

    pub async fn post(&self, path: &str, body: Value) -> TestResponse {
        self.request(Method::POST, path, Some(body)).await
    }

    pub async fn post_empty(&self, path: &str) -> TestResponse {
        self.request(Method::POST, path, None).await
    }

    pub async fn put(&self, path: &str, body: Value) -> TestResponse {
        self.request(Method::PUT, path, Some(body)).await
    }

    pub async fn patch(&self, path: &str, body: Value) -> TestResponse {
        self.request(Method::PATCH, path, Some(body)).await
    }

    pub async fn delete(&self, path: &str) -> TestResponse {
        self.request(Method::DELETE, path, None).await
    }

    /// Envoie un formulaire `multipart/form-data` (réponse d'entretien, CV).
    pub async fn post_multipart(&self, path: &str, parts: &[FormPart<'_>]) -> TestResponse {
        let (content_type, body) = multipart_body(parts);
        let request = Request::post(path)
            .header(header::CONTENT_TYPE, content_type)
            .body(Body::from(body))
            .unwrap();
        self.send(request).await
    }

    /// Jeton de session actuellement détenu (s'il y en a un).
    pub fn session_token(&self) -> Option<String> {
        self.session.lock().unwrap().clone()
    }

    /// Inscrit un utilisateur et garde son cookie de session.
    pub async fn register(&self, email: &str) -> Value {
        let response = self
            .post(
                "/api/auth/register",
                json!({
                    "email": email,
                    "password": "correct horse battery",
                    "display_name": "Alex Martin",
                }),
            )
            .await;
        response.assert_status(StatusCode::CREATED);
        response.json()
    }

    /// Enregistre la clé Gemini de test pour l'utilisateur connecté.
    pub async fn add_gemini_key(&self) -> Value {
        let response = self
            .put(
                "/api/ai/settings",
                json!({ "provider": "own_key", "api_key": TEST_GEMINI_KEY }),
            )
            .await;
        response.assert_status(StatusCode::OK);
        response.json()
    }

    fn update_session(&self, headers: &HeaderMap) {
        for value in headers.get_all(header::SET_COOKIE) {
            let Ok(raw) = value.to_str() else { continue };
            let Some(rest) = raw.strip_prefix(&format!("{SESSION_COOKIE}=")) else {
                continue;
            };
            let token = rest.split(';').next().unwrap_or_default();
            let expired = raw.contains("Max-Age=0");
            *self.session.lock().unwrap() = if token.is_empty() || expired {
                None
            } else {
                Some(token.to_owned())
            };
        }
    }
}

/// En-tête `Content-Type` et corps d'un formulaire.
fn multipart_body(parts: &[FormPart<'_>]) -> (String, Vec<u8>) {
    const BOUNDARY: &str = "hublot-test-boundary-7MA4YWxkTrZu0gW";
    let mut body: Vec<u8> = Vec::new();
    for part in parts {
        match part {
            FormPart::Text(name, value) => {
                body.extend_from_slice(
                    format!(
                        "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"
                    )
                    .as_bytes(),
                );
            }
            FormPart::File(name, mime, bytes) => {
                body.extend_from_slice(
                    format!(
                        "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"answer.wav\"\r\nContent-Type: {mime}\r\n\r\n"
                    )
                    .as_bytes(),
                );
                body.extend_from_slice(bytes);
                body.extend_from_slice(b"\r\n");
            }
        }
    }
    body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={BOUNDARY}"), body)
}

/// Partie d'un formulaire multipart de test.
pub enum FormPart<'a> {
    /// Champ texte : nom, valeur.
    Text(&'a str, &'a str),
    /// Fichier : nom, type MIME, contenu.
    File(&'a str, &'a str, &'a [u8]),
}

/// Petit fichier WAV conforme au contrat (PCM 16 bits, mono, 16 kHz) :
/// `duration_ms` millisecondes de silence.
pub fn wav_16k_mono(duration_ms: usize) -> Vec<u8> {
    let samples = 16 * duration_ms;
    hublot_core::interview::wav::wrap_pcm16_mono(&vec![0u8; samples * 2], 16_000)
}
