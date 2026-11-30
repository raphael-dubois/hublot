//! Persistance : les données survivent à un redémarrage complet de l'API.
//!
//! On crée des données, on ferme le pool et on jette l'application, puis on
//! reconstruit une application neuve sur la même base : tout est toujours là,
//! et la session (stockée en base) est toujours valide.

mod common;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{TestApp, test_config};
use hublot_api::AppState;
use serde_json::json;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn data_survives_an_application_restart(
    pool_options: PgPoolOptions,
    connect_options: PgConnectOptions,
) {
    // Première « vie » de l'API.
    let first_pool = pool_options
        .clone()
        .connect_with(connect_options.clone())
        .await
        .unwrap();
    let first_app = TestApp::from_state(
        AppState::new(first_pool.clone(), test_config(&[])),
        first_pool.clone(),
    );
    let client = first_app.client();
    client.register("alex@example.com").await;
    let application = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Développeur Rust", "status": "applied" }),
        )
        .await
        .json();
    client
        .post(
            "/api/notes",
            json!({ "title": "Sprint 1", "content": "Mise en place de la CI" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    let token = client.session_token().unwrap();

    // Arrêt complet : pool fermé, état et routeur détruits.
    first_pool.close().await;
    drop(client);
    drop(first_app);

    // Seconde « vie » : nouveau pool, nouvel état, nouveau routeur.
    let second_pool = pool_options.connect_with(connect_options).await.unwrap();
    let second_app = TestApp::from_state(
        AppState::new(second_pool.clone(), test_config(&[])),
        second_pool,
    );
    let client = second_app.client();

    // La session enregistrée en base est toujours valide…
    let me = client
        .send(
            Request::get("/api/auth/me")
                .header(header::COOKIE, format!("hublot_session={token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    me.assert_status(StatusCode::OK);

    // … et on peut aussi se reconnecter avec le mot de passe.
    client
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": "correct horse battery" }),
        )
        .await
        .assert_status(StatusCode::OK);

    let applications = client.get("/api/applications").await.json();
    assert_eq!(applications["total"], 1);
    assert_eq!(applications["items"][0]["id"], application["id"]);
    assert_eq!(applications["items"][0]["status"], "applied");
    let notes = client.get("/api/notes").await.json();
    assert_eq!(notes["total"], 1);
    assert_eq!(notes["items"][0]["title"], "Sprint 1");
}
