//! Les agents d'un compte, vus par la personne : clés d'accès, droits, coupure, mots, et
//! ce que l'export en dit.

mod common;

use axum::http::StatusCode;
use common::TestApp;
use common::agents::{Agent, new_key};
use hublot_core::repo::MIGRATOR;
use serde_json::{Value, json};
use sqlx::PgPool;

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_key_is_shown_once_and_opens_until_it_is_cut(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    let empty = client.get("/api/agents").await.json();
    assert_eq!(empty["total"], 0);
    assert_eq!(empty["server_url"], "http://localhost:5173/mcp");

    let nameless = client.post("/api/agents", json!({ "name": " " })).await;
    nameless.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(nameless.json()["error"]["details"]["name"].is_string());

    let (card, key) = new_key(&client, "Muse", json!({ "can_write": true })).await;
    assert!(key.starts_with("hublot_") && key.len() == 50);
    assert_eq!(card["host"], Value::Null);
    assert_eq!(
        (&card["can_write"], &card["can_read_profile"]),
        (&json!(true), &json!(false))
    );
    let kept: Vec<u8> = sqlx::query_scalar("SELECT secret_hash FROM agent_secrets")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(kept.len(), 32, "only the fingerprint is stored");
    assert!(!String::from_utf8_lossy(&client.get("/api/agents").await.body).contains(&key));

    let agent = Agent::new(&app, &key);
    let path = format!("/api/agents/{}", card["id"].as_str().unwrap());
    let renamed = client
        .patch(&path, json!({ "name": "Mon Muse" }))
        .await
        .json();
    assert_eq!(
        (&renamed["name"], &renamed["can_write"]),
        (&json!("Mon Muse"), &json!(true))
    );
    let application = json!({ "company": "Acme", "job_title": "Dev" });
    let application = client.post("/api/applications", application).await.json();
    let word = json!({ "application_id": application["id"], "text": "Relancez Acme." });
    agent.uses("leave_word", word).await;

    let cut = client.post_empty(&format!("{path}/revoke")).await;
    cut.assert_status(StatusCode::OK);
    assert!(cut.json()["revoked_at"].is_string());
    let refused = agent.ask("tools/list", json!({})).await;
    refused.assert_status(StatusCode::UNAUTHORIZED);
    // Ses mots restent, signés de son nom, jusqu'à ce qu'on les efface.
    let words = client.get("/api/agents/words").await.json();
    assert_eq!(words["items"][0]["agent_name"], "Mon Muse");
    client
        .delete(&path)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(client.get("/api/agents/words").await.json()["total"], 0);
    assert_eq!(client.get("/api/agents").await.json()["total"], 0);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_account_has_ten_agents_at_most(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let mut last = Value::Null;
    for number in 0..10 {
        last = new_key(&client, &format!("Agent {number}"), json!({}))
            .await
            .0;
    }
    let refused = client
        .post("/api/agents", json!({ "name": "De trop" }))
        .await;
    refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(client.get("/api/agents").await.json()["total"], 10);
    // Un agent coupé ne prend plus de place.
    let path = format!("/api/agents/{}/revoke", last["id"].as_str().unwrap());
    client.post_empty(&path).await.assert_status(StatusCode::OK);
    new_key(&client, "Remplaçant", json!({})).await;
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn nobody_touches_the_agents_of_someone_else(pool: PgPool) {
    let app = TestApp::new(pool);
    let alice = app.client();
    alice.register("alice@example.com").await;
    let (card, key) = new_key(&alice, "Claude", json!({ "can_write": true })).await;
    let application = json!({ "company": "Acme", "job_title": "Dev" });
    let application = alice.post("/api/applications", application).await.json();
    let agent = Agent::new(&app, &key);
    let word = json!({ "application_id": application["id"], "text": "Relancez Acme." });
    agent.uses("leave_word", word).await;
    let word = alice.get("/api/agents/words").await.json()["items"][0].clone();

    let bob = app.client();
    bob.register("bob@example.com").await;
    let path = format!("/api/agents/{}", card["id"].as_str().unwrap());
    let seen = format!("/api/agents/words/{}/seen", word["id"].as_str().unwrap());
    for refused in [
        bob.patch(&path, json!({ "can_read_profile": true })).await,
        bob.post_empty(&format!("{path}/revoke")).await,
        bob.delete(&path).await,
        bob.post_empty(&seen).await,
    ] {
        refused.assert_status(StatusCode::NOT_FOUND);
    }
    assert_eq!(bob.get("/api/agents").await.json()["total"], 0);
    assert_eq!(bob.get("/api/agents/words").await.json()["total"], 0);
    let words = alice.get("/api/agents/words").await.json();
    assert_eq!(words["items"][0]["seen_at"], Value::Null);
    agent.uses("list_my_words", json!({})).await;

    let visitor = app.client();
    for path in ["/api/agents", "/api/agents/words"] {
        visitor
            .get(path)
            .await
            .assert_status(StatusCode::UNAUTHORIZED);
    }
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_visit_ends_after_a_pause(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    let (_, key) = new_key(&client, "Claude", json!({})).await;
    let agent = Agent::new(&app, &key);
    // Regarder la liste des outils n'est pas une visite.
    agent.tools().await;
    let visits = async || client.get("/api/agents").await.json()["items"][0]["visits"].clone();
    assert_eq!(visits().await, json!([]));
    agent.uses("list_searches", json!({})).await;
    agent.uses("list_searches", json!({})).await;
    assert_eq!(visits().await.as_array().unwrap().len(), 1);
    sqlx::query(
        "UPDATE agent_visits SET started_at = started_at - interval '1 hour', \
         ended_at = ended_at - interval '1 hour'",
    )
    .execute(&pool)
    .await
    .unwrap();
    agent.uses("list_searches", json!({})).await;
    assert_eq!(visits().await.as_array().unwrap().len(), 2);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn the_export_has_the_agents_without_their_keys(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let (_, key) = new_key(&client, "Claude", json!({ "can_write": true })).await;
    let application = json!({ "company": "Acme", "job_title": "Dev" });
    let application = client.post("/api/applications", application).await.json();
    let word = json!({ "application_id": application["id"], "text": "Relancez Acme." });
    Agent::new(&app, &key).uses("leave_word", word).await;

    let export = client.get("/api/account/export").await;
    export.assert_status(StatusCode::OK);
    let text = String::from_utf8_lossy(&export.body).into_owned();
    assert!(!text.contains(&key) && !text.contains("secret_hash"));
    let agent = &export.json()["agents"][0];
    assert_eq!(agent["name"], "Claude");
    assert_eq!(agent["visits"][0]["words"], 1);
    assert_eq!(agent["messages"][0]["text"], "Relancez Acme.");
}
