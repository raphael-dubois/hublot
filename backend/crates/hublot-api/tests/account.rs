//! Mot de passe, export RGPD et suppression du compte.

mod common;

use std::time::Duration;

use axum::http::{StatusCode, header};
use common::{FormPart, TestApp, test_config};
use hublot_api::AppState;
use hublot_api::gate::Gate;
use serde_json::json;
use sqlx::PgPool;

const PASSWORD: &str = "correct horse battery";

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn password_change_requires_the_current_one_and_closes_other_sessions(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let other_device = app.client();
    other_device
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": PASSWORD }),
        )
        .await
        .assert_status(StatusCode::OK);

    let missing = client
        .post(
            "/api/auth/password",
            json!({ "current_password": null, "new_password": "a brand new secret" }),
        )
        .await;
    missing.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(missing.json()["error"]["details"]["current_password"].is_string());

    let wrong = client
        .post(
            "/api/auth/password",
            json!({ "current_password": "not my password", "new_password": "a brand new secret" }),
        )
        .await;
    wrong.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(wrong.json()["error"]["details"]["current_password"].is_string());

    let too_short = client
        .post(
            "/api/auth/password",
            json!({ "current_password": PASSWORD, "new_password": "short" }),
        )
        .await;
    too_short.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(too_short.json()["error"]["details"]["new_password"].is_string());

    client
        .post(
            "/api/auth/password",
            json!({ "current_password": PASSWORD, "new_password": "a brand new secret" }),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);

    // La session courante reste valide, les autres sont fermées.
    client
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::OK);
    other_device
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let fresh = app.client();
    fresh
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": PASSWORD }),
        )
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    fresh
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": "a brand new secret" }),
        )
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn export_contains_every_dataset_but_no_secret(pool: PgPool) {
    let app = TestApp::with_ai(pool, common::test_config(&[]));
    let client = app.client();
    client.register("alex@example.com").await;

    let api_key = "AIzaSyExportMustNeverContainThisKey9876";
    client
        .put(
            "/api/ai/settings",
            json!({ "provider": "own_key", "api_key": api_key }),
        )
        .await
        .assert_status(StatusCode::OK);
    let application = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .json();
    client
        .post(
            "/api/notes",
            json!({ "title": "Confidentiel", "content": "Note privée", "is_private": true }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    client
        .post(
            "/api/stories",
            json!({ "title": "T", "situation": "S", "task": "T", "action": "A", "result": "R" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    client
        .post(
            "/api/real-interviews",
            json!({ "application_id": application["id"], "date": "2026-11-28", "kind": "hr" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    let started = client
        .post(
            "/api/mock-interviews",
            json!({ "kind": "hr", "question_count": 3 }),
        )
        .await
        .json();
    let id = started["interview"]["id"].as_str().unwrap();
    client
        .post_multipart(
            &format!("/api/mock-interviews/{id}/answer"),
            &[
                FormPart::Text("index", "0"),
                FormPart::Text("text", "Bonjour, je suis Alex."),
            ],
        )
        .await
        .assert_status(StatusCode::OK);
    client
        .post_empty(&format!("/api/mock-interviews/{id}/finish"))
        .await
        .assert_status(StatusCode::OK);

    let response = client.get("/api/account/export").await;
    response.assert_status(StatusCode::OK);
    assert_eq!(
        response.headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"hublot-export.json\""
    );
    let raw = String::from_utf8(response.body.to_vec()).unwrap();
    for secret in [api_key, "$argon2", "password_hash", "api_key", "ciphertext"] {
        assert!(
            !raw.contains(secret),
            "the export must not contain {secret}"
        );
    }
    let export = response.json();
    assert_eq!(export["user"]["email"], "alex@example.com");
    assert_eq!(export["profile"]["situation"], "job_seeking");
    assert_eq!(
        export["ai_settings"],
        json!({ "provider": "own_key", "has_own_key": true, "auto_analysis": true })
    );
    assert_eq!(export["applications"].as_array().unwrap().len(), 1);
    assert_eq!(export["notes"][0]["is_private"], true);
    assert_eq!(export["career_stories"].as_array().unwrap().len(), 1);
    assert_eq!(export["real_interviews"].as_array().unwrap().len(), 1);
    let mock = &export["mock_interviews"][0];
    assert_eq!(mock["status"], "completed");
    assert_eq!(mock["turns"].as_array().unwrap().len(), 1);
    assert!(mock["evaluation"]["overall_score"].is_i64());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn export_answers_429_when_too_many_are_already_running(pool: PgPool) {
    let mut state = AppState::new(pool.clone(), test_config(&[]));
    state.export_gate = Gate::new(0, Duration::from_millis(10));
    let client = TestApp::from_state(state, pool).client();
    client.register("alex@example.com").await;

    let response = client.get("/api/account/export").await;
    response.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(response.error_code(), "RATE_LIMITED");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn account_deletion_needs_confirmation_and_removes_everything(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let other = app.client();
    other.register("other@example.com").await;
    for c in [&client, &other] {
        c.post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev" }),
        )
        .await
        .assert_status(StatusCode::CREATED);
        c.post("/api/notes", json!({ "title": "N", "content": "C" }))
            .await
            .assert_status(StatusCode::CREATED);
    }

    let refused = client
        .request(
            axum::http::Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "supprimer" })),
        )
        .await;
    refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(refused.json()["error"]["details"]["confirm"].is_string());

    let deleted = client
        .request(
            axum::http::Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await;
    deleted.assert_status(StatusCode::NO_CONTENT);
    assert!(
        deleted.headers[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    client
        .get("/api/auth/me")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    app.client()
        .post(
            "/api/auth/login",
            json!({ "email": "alex@example.com", "password": PASSWORD }),
        )
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    // Plus aucune ligne pour cet utilisateur, dans aucune table.
    let user_id = user["id"].as_str().unwrap();
    for table in ["users", "sessions", "profiles", "applications", "notes"] {
        let column = if table == "users" { "id" } else { "user_id" };
        let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT count(*) FROM {table} WHERE {column} = $1::uuid"
        )))
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(count, 0, "{table}");
    }
    // Les données de l'autre utilisateur sont intactes.
    assert_eq!(other.get("/api/applications").await.json()["total"], 1);
    assert_eq!(other.get("/api/notes").await.json()["total"], 1);
}
