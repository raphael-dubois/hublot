//! CRUD, filtres, tri et pagination des candidatures.

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn create(client: &Client, body: Value) -> Value {
    let response = client.post("/api/applications", body).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn full_crud_cycle(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    // Création : seuls company et job_title sont obligatoires.
    let created = create(
        &client,
        json!({ "company": " Acme ", "job_title": "Développeur backend Rust" }),
    )
    .await;
    assert_eq!(created["company"], "Acme");
    assert_eq!(created["status"], "wishlist");
    for key in [
        "contract_type",
        "source",
        "offer_url",
        "offer_text",
        "location",
        "remote_policy",
        "salary",
        "applied_at",
        "follow_up_at",
        "notes",
        "match_analysis",
    ] {
        assert_eq!(created[key], Value::Null, "{key} must be present and null");
    }
    let id = created["id"].as_str().unwrap().to_owned();

    // Lecture.
    let fetched = client.get(&format!("/api/applications/{id}")).await;
    fetched.assert_status(StatusCode::OK);
    assert_eq!(fetched.json(), created);

    // PATCH partiel : seuls les champs envoyés changent, null efface.
    let patched = client
        .patch(
            &format!("/api/applications/{id}"),
            json!({
                "status": "applied",
                "applied_at": "2026-11-20",
                "follow_up_at": "2026-11-27",
                "contract_type": "cdi",
                "source": "welcome_to_the_jungle",
                "remote_policy": "hybrid",
                "salary": "38-42 k€",
                "offer_url": "https://example.com/jobs/42",
                "notes": "Relancer la RH"
            }),
        )
        .await;
    patched.assert_status(StatusCode::OK);
    let patched = patched.json();
    assert_eq!(patched["status"], "applied");
    assert_eq!(patched["applied_at"], "2026-11-20");
    assert_eq!(patched["source"], "welcome_to_the_jungle");
    assert_eq!(patched["company"], "Acme");

    let cleared = client
        .patch(&format!("/api/applications/{id}"), json!({ "notes": null }))
        .await;
    cleared.assert_status(StatusCode::OK);
    assert_eq!(cleared.json()["notes"], Value::Null);
    assert_eq!(cleared.json()["salary"], "38-42 k€");

    // Suppression.
    client
        .delete(&format!("/api/applications/{id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let gone = client.get(&format!("/api/applications/{id}")).await;
    gone.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(gone.error_code(), "NOT_FOUND");
    client
        .delete(&format!("/api/applications/{id}"))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn create_validates_required_fields_and_enums(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let missing = client
        .post("/api/applications", json!({ "company": "  " }))
        .await;
    missing.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = missing.json()["error"]["details"].clone();
    assert!(details["company"].is_string());
    assert!(details["job_title"].is_string());

    let bad_status = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev", "status": "ghosted" }),
        )
        .await;
    bad_status.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(bad_status.json()["error"]["details"]["status"].is_string());

    let bad_url = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Dev", "offer_url": "javascript:alert(1)" }),
        )
        .await;
    bad_url.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn list_supports_filters_search_sort_and_pagination(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    create(
        &client,
        json!({ "company": "Acme", "job_title": "Développeur Rust", "status": "applied", "contract_type": "cdi", "follow_up_at": "2026-12-05" }),
    )
    .await;
    create(
        &client,
        json!({ "company": "Globex", "job_title": "Data engineer", "status": "applied", "contract_type": "freelance", "follow_up_at": "2026-12-01" }),
    )
    .await;
    create(
        &client,
        json!({ "company": "Initech", "job_title": "Alternant backend", "contract_type": "apprenticeship", "notes": "Stack 100% Rust" }),
    )
    .await;

    let all = client.get("/api/applications").await.json();
    assert_eq!(all["total"], 3);
    // Tri par défaut : dernière modifiée d'abord.
    assert_eq!(all["items"][0]["company"], "Initech");

    let applied = client.get("/api/applications?status=applied").await.json();
    assert_eq!(applied["total"], 2);

    let freelance = client
        .get("/api/applications?contract_type=freelance&status=")
        .await
        .json();
    assert_eq!(freelance["total"], 1);
    assert_eq!(freelance["items"][0]["company"], "Globex");

    // Recherche insensible à la casse dans l'entreprise, le poste, les notes…
    let rust = client.get("/api/applications?q=RUST").await.json();
    assert_eq!(rust["total"], 2);
    // … et `%` est cherché tel quel (pas un joker SQL).
    let percent = client.get("/api/applications?q=100%25").await.json();
    assert_eq!(percent["total"], 1);

    let by_follow_up = client
        .get("/api/applications?sort=follow_up_asc")
        .await
        .json();
    let order: Vec<&str> = by_follow_up["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["company"].as_str().unwrap())
        .collect();
    assert_eq!(order, vec!["Globex", "Acme", "Initech"]);

    let page = client
        .get("/api/applications?sort=created_desc&limit=1&offset=1")
        .await
        .json();
    assert_eq!(page["total"], 3);
    assert_eq!(page["items"].as_array().unwrap().len(), 1);
    assert_eq!(page["items"][0]["company"], "Globex");

    let invalid = client.get("/api/applications?status=ghosted").await;
    invalid.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(invalid.json()["error"]["details"]["status"].is_string());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_date_is_read_in_several_ways_and_written_in_one(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    // Un zéro oublié ou une espace en trop ne bloquent personne.
    let application = create(
        &client,
        json!({ "company": "Acme", "job_title": "Dev", "applied_at": "2026-1-5", "follow_up_at": " 2026-01-12 " }),
    )
    .await;
    assert_eq!(application["applied_at"], "2026-01-05");
    assert_eq!(application["follow_up_at"], "2026-01-12");
    let found = client
        .get("/api/applications?applied_from=2026-1-5&applied_to=2026-01-05")
        .await
        .json();
    assert_eq!(found["total"], 1);

    let path = format!("/api/applications/{}", application["id"].as_str().unwrap());
    let cleared = client
        .patch(&path, json!({ "follow_up_at": null }))
        .await
        .json();
    assert_eq!(cleared["applied_at"], "2026-01-05");
    assert_eq!(cleared["follow_up_at"], Value::Null);

    for wrong in [
        json!("2026-02-30"),
        json!("05/01/2026"),
        json!("2026-01-05T00:00:00Z"),
        json!(""),
        json!(20260105),
        json!([2026, 5]),
    ] {
        let refused = client.patch(&path, json!({ "applied_at": wrong })).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        let details = &refused.json()["error"]["details"];
        assert!(details["applied_at"].is_string(), "{wrong}");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn deleting_an_application_detaches_its_notes(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let application = create(&client, json!({ "company": "Acme", "job_title": "Dev" })).await;
    let application_id = application["id"].as_str().unwrap();
    let note = client
        .post(
            "/api/notes",
            json!({ "title": "Préparation", "content": "Questions à poser", "application_id": application_id }),
        )
        .await
        .json();
    assert_eq!(note["application_id"], application_id);

    client
        .delete(&format!("/api/applications/{application_id}"))
        .await
        .assert_status(StatusCode::NO_CONTENT);

    let note = client
        .get(&format!("/api/notes/{}", note["id"].as_str().unwrap()))
        .await;
    note.assert_status(StatusCode::OK);
    assert_eq!(note.json()["application_id"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn malformed_id_is_not_found(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let response = client.get("/api/applications/not-a-uuid").await;
    response.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(response.error_code(), "NOT_FOUND");
}
