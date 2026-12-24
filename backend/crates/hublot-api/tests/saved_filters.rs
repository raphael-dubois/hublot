//! Filtres enregistrés : une recherche de candidatures gardée sous un nom.

mod common;

use axum::http::{Method, StatusCode};
use common::{Client, TestApp};
use hublot_core::repo::storage;
use serde_json::{Value, json};
use sqlx::PgPool;

const QUERY: &str = "contract_type=cdi,none&remote_policy=remote&sort=score_desc";

async fn save(client: &Client, name: &str, query: &str) -> Value {
    let response = client
        .post(
            "/api/saved-filters",
            json!({ "name": name, "query": query }),
        )
        .await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

async fn names(client: &Client) -> Vec<String> {
    let list = client.get("/api/saved-filters").await;
    list.assert_status(StatusCode::OK);
    let list = list.json();
    let items = list["items"].as_array().unwrap();
    assert_eq!(list["total"], items.len());
    items
        .iter()
        .map(|filter| filter["name"].as_str().unwrap().to_owned())
        .collect()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_filter_is_saved_renamed_changed_and_deleted(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    assert!(names(&client).await.is_empty());

    let saved = save(&client, "  Télétravail ", QUERY).await;
    assert_eq!(saved["name"], "Télétravail");
    assert_eq!(saved["query"], QUERY);
    assert!(saved["created_at"].as_str().unwrap().ends_with('Z'));
    let path = format!("/api/saved-filters/{}", saved["id"].as_str().unwrap());

    // Ordre alphabétique, sans tenir compte des accents ni des majuscules.
    save(&client, "zone Lyon", "q=lyon").await;
    save(&client, "À relancer", "follow_up=due").await;
    assert_eq!(
        names(&client).await,
        ["À relancer", "Télétravail", "zone Lyon"]
    );

    let renamed = client
        .patch(&path, json!({ "name": "CDI à distance" }))
        .await;
    renamed.assert_status(StatusCode::OK);
    assert_eq!(renamed.json()["name"], "CDI à distance");
    assert_eq!(renamed.json()["query"], QUERY);
    let changed = client
        .patch(&path, json!({ "query": "status=applied" }))
        .await;
    changed.assert_status(StatusCode::OK);
    assert_eq!(changed.json()["name"], "CDI à distance");
    assert_eq!(changed.json()["query"], "status=applied");

    client
        .delete(&path)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .delete(&path)
        .await
        .assert_status(StatusCode::NOT_FOUND);
    client
        .patch(&path, json!({ "name": "Perdu" }))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    assert_eq!(names(&client).await, ["À relancer", "zone Lyon"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_filters_and_a_sort_can_be_saved(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    // Tous les paramètres de la liste sont acceptés, et la liste sait les relire.
    let every_filter = "status=applied,interview&contract_type=cdi&source=none&remote_policy=hybrid\
                        &skill=docker&min_score=60&applied_from=2026-11-01&applied_to=2026-12-31\
                        &follow_up=planned&analysis_todo=false&q=chef+de+projet&sort=company_asc";
    save(&client, "Tout", every_filter).await;
    client
        .get(&format!("/api/applications?{every_filter}"))
        .await
        .assert_status(StatusCode::OK);

    for query in [
        "status=ghosted",
        "min_score=200",
        "sort=random",
        "view=summary",
        "status=applied&limit=10",
        "status=applied&offset=10",
        "couleur=bleu",
        "n'importe quoi",
        "  ",
    ] {
        let refused = client
            .post(
                "/api/saved-filters",
                json!({ "name": "Non", "query": query }),
            )
            .await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(
            refused.json()["error"]["details"]["query"].is_string(),
            "{query}"
        );
    }

    let nameless = client.post("/api/saved-filters", json!({})).await;
    nameless.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = nameless.json()["error"]["details"].clone();
    assert!(details["name"].is_string() && details["query"].is_string());
    let long_name = json!({ "name": "n".repeat(61), "query": "q=a" });
    let too_long = client.post("/api/saved-filters", long_name).await;
    too_long.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(too_long.json()["error"]["details"]["name"].is_string());
    assert_eq!(names(&client).await, ["Tout"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn names_are_unique_and_twenty_at_most(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    save(&client, "Été", "status=applied").await;
    let other = save(&client, "Hiver", "status=applied").await;
    let path = format!("/api/saved-filters/{}", other["id"].as_str().unwrap());

    let again = client
        .post(
            "/api/saved-filters",
            json!({ "name": "ÉTÉ", "query": "q=a" }),
        )
        .await;
    again.assert_status(StatusCode::CONFLICT);
    assert_eq!(again.error_code(), "CONFLICT");
    client
        .patch(&path, json!({ "name": "été" }))
        .await
        .assert_status(StatusCode::CONFLICT);
    // Changer la casse de son propre nom reste possible.
    client
        .patch(&path, json!({ "name": "HIVER" }))
        .await
        .assert_status(StatusCode::OK);

    for i in 3..=20 {
        save(&client, &format!("Filtre {i}"), "status=applied").await;
    }
    let extra = client
        .post(
            "/api/saved-filters",
            json!({ "name": "De trop", "query": "q=a" }),
        )
        .await;
    extra.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(extra.json()["error"]["details"]["name"].is_string());
    assert_eq!(names(&client).await.len(), 20);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn saved_filters_stay_private_and_leave_with_the_account(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let user_id = user["id"].as_str().unwrap().parse().unwrap();
    let before = storage::used_bytes(&pool, user_id).await.unwrap();
    let saved = save(&client, "Mes CDI", QUERY).await;
    let path = format!("/api/saved-filters/{}", saved["id"].as_str().unwrap());
    let used = storage::used_bytes(&pool, user_id).await.unwrap() - before;
    assert_eq!(used, 512 + "Mes CDI".len() as i64 + QUERY.len() as i64);

    let other = app.client();
    other.register("other@example.com").await;
    assert!(names(&other).await.is_empty());
    other
        .patch(&path, json!({ "name": "Volé" }))
        .await
        .assert_status(StatusCode::NOT_FOUND);
    other
        .delete(&path)
        .await
        .assert_status(StatusCode::NOT_FOUND);
    // Le même nom est libre sur un autre compte.
    save(&other, "Mes CDI", "status=applied").await;
    app.client()
        .get("/api/saved-filters")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["saved_filters"], json!([saved]));

    client
        .request(
            Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM saved_filters")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 1, "only the other account's filter is left");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_account_cannot_save_a_filter(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let saved = save(&client, "Avant", "status=applied").await;
    sqlx::query(
        "INSERT INTO notes (id, user_id, title, content) \
         VALUES (gen_random_uuid(), $1::uuid, 'n', repeat('a', $2))",
    )
    .bind(user["id"].as_str().unwrap())
    .bind(storage::MAX_ACCOUNT_BYTES as i32)
    .execute(&pool)
    .await
    .unwrap();

    let refused = client
        .post(
            "/api/saved-filters",
            json!({ "name": "Après", "query": "q=a" }),
        )
        .await;
    refused.assert_status(StatusCode::CONFLICT);
    let message = refused.json()["error"]["message"].to_string();
    assert!(message.contains("Votre compte est plein"), "{message}");
    assert_eq!(names(&client).await, ["Avant"]);
    // Raccourcir un filtre reste possible.
    client
        .patch(
            &format!("/api/saved-filters/{}", saved["id"].as_str().unwrap()),
            json!({ "query": "q=a" }),
        )
        .await
        .assert_status(StatusCode::OK);
}
