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

use std::collections::HashMap;
use std::sync::Mutex;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use http_body_util::BodyExt;
use hublot_api::{AppState, Config, routes};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// Nom du cookie de session défini par le contrat.
pub const SESSION_COOKIE: &str = "hublot_session";

/// Configuration de test : mode démo IA, LinkedIn désactivé, sauf surcharge.
pub fn test_config(overrides: &[(&str, &str)]) -> Config {
    let mut values: HashMap<String, String> = HashMap::from([
        ("APP_ENV".to_owned(), "development".to_owned()),
        // Le pool est fourni par `#[sqlx::test]` : cette URL n'est pas utilisée.
        ("DATABASE_URL".to_owned(), "postgres://unused".to_owned()),
        (
            "FRONTEND_URL".to_owned(),
            "http://localhost:5173".to_owned(),
        ),
        ("AI_DAILY_QUOTA".to_owned(), "30".to_owned()),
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

    /// Nouveau « navigateur » sans cookie.
    pub fn client(&self) -> Client {
        Client {
            router: self.router.clone(),
            session: Mutex::new(None),
        }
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
            request.headers_mut().insert(
                header::COOKIE,
                format!("{SESSION_COOKIE}={token}").parse().unwrap(),
            );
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
