//! Le serveur MCP, vu par un agent : le protocole, ce qu'il lit et ce qu'il laisse.
//! L'accord de la personne a ses tests dans `agent_oauth.rs`, ses réglages dans
//! `agents.rs`.

mod common;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::agents::{Agent, MODERN, new_key};
use common::offers::{Answer, offer, state_with_offers};
use common::{Client, TestApp};
use hublot_core::repo::MIGRATOR;
use serde_json::{Value, json};
use sqlx::PgPool;

const EVERYTHING: fn() -> Value = || json!({ "can_write": true, "can_read_profile": true });

/// Une personne qui a une recherche, dont le service donne ces réponses.
async fn person(pool: PgPool, answers: Vec<Answer>) -> (TestApp, Client, Value) {
    let (state, _) = state_with_offers(pool.clone(), &[], answers);
    let app = TestApp::from_state(state, pool);
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put(
            "/api/profile",
            json!({ "skills": ["Rust", "Docker"], "target_role": "Développeuse backend" }),
        )
        .await
        .assert_status(StatusCode::OK);
    let search = client
        .post(
            "/api/job-searches",
            json!({ "query": "backend", "place": "Lyon" }),
        )
        .await;
    search.assert_status(StatusCode::CREATED);
    let search = search.json();
    (app, client, search)
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn without_access_an_agent_learns_where_to_ask(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    let challenge = |response: &common::TestResponse| {
        response.assert_status(StatusCode::UNAUTHORIZED);
        let value = &response.headers[header::WWW_AUTHENTICATE];
        value.to_str().unwrap().to_owned()
    };
    let never_asked = client.post("/mcp", json!({})).await;
    assert_eq!(
        challenge(&never_asked),
        "Bearer resource_metadata=\"http://localhost:5173/.well-known/\
         oauth-protected-resource/mcp\", scope=\"offers words profile searches\""
    );
    let wrong_key = Agent::new(&app, "hublot_inventee")
        .ask("tools/list", json!({}))
        .await;
    assert!(challenge(&wrong_key).starts_with("Bearer error=\"invalid_token\", "));
    // Le cookie d'une personne n'ouvre pas la porte des agents.
    client.register("alex@example.com").await;
    challenge(&client.post("/mcp", json!({})).await);

    // Hublot n'a ni session, ni flux ouvert.
    for method in [Method::GET, Method::DELETE] {
        client
            .request(method, "/mcp", None)
            .await
            .assert_status(StatusCode::METHOD_NOT_ALLOWED);
    }

    // De l'adresse du serveur, un agent retrouve tout le reste.
    let resource = client
        .get("/.well-known/oauth-protected-resource/mcp")
        .await;
    resource.assert_status(StatusCode::OK);
    let resource = resource.json();
    assert_eq!(resource["resource"], "http://localhost:5173/mcp");
    assert_eq!(
        resource["authorization_servers"],
        json!(["http://localhost:5173"])
    );
    let server = client
        .get("/.well-known/oauth-authorization-server")
        .await
        .json();
    assert_eq!(server["issuer"], "http://localhost:5173");
    assert_eq!(server["code_challenge_methods_supported"], json!(["S256"]));
    assert_eq!(server["client_id_metadata_document_supported"], true);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_web_page_cannot_speak_for_an_agent(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let (_, key) = new_key(&client, "Claude", json!({})).await;
    let from = async |origin: &str| {
        let request = Request::post("/mcp")
            .header(header::ORIGIN, origin)
            .header(header::AUTHORIZATION, format!("bearer {key}"))
            .body(Body::from(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#))
            .unwrap();
        app.client().send(request).await.status
    };
    assert_eq!(from("https://evil.example").await, StatusCode::FORBIDDEN);
    assert_eq!(from("null").await, StatusCode::FORBIDDEN);
    assert_eq!(from("http://localhost:5173").await, StatusCode::OK);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn both_generations_of_the_protocol_are_spoken(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    let (_, key) = new_key(&client, "Claude", EVERYTHING()).await;
    let agent = Agent::new(&app, &key);

    let discovered = agent.ask("server/discover", json!({})).await;
    discovered.assert_status(StatusCode::OK);
    let result = &discovered.json()["result"];
    assert_eq!(result["resultType"], "complete");
    assert_eq!(result["supportedVersions"][0], MODERN);
    let server = &result["_meta"]["io.modelcontextprotocol/serverInfo"];
    assert_eq!(server["name"], "hublot");
    let listed = agent.ask("tools/list", json!({})).await.json();
    assert_eq!(listed["id"], 7);
    assert_eq!(listed["result"]["cacheScope"], "private");
    assert!(listed["result"]["ttlMs"].as_u64().unwrap() > 0);
    let unknown = agent.ask("prompts/list", json!({})).await;
    unknown.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(unknown.json()["error"]["code"], -32601);
    let params = json!({ "name": "delete_everything", "arguments": {} });
    let unknown = agent.ask("tools/call", params).await.json();
    assert_eq!(unknown["error"]["code"], -32602);

    // Un agent d'avant 2026 se présente d'abord.
    let hello = json!({
        "jsonrpc": "2.0", "id": 0, "method": "initialize",
        "params": {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": { "name": "ancien", "version": "1" }
        }
    });
    let hello = agent.send(&[], &hello).await;
    hello.assert_status(StatusCode::OK);
    assert_eq!(hello.json()["result"]["protocolVersion"], "2025-06-18");
    let version = [("mcp-protocol-version", "2025-06-18")];
    let ready = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
    let ready = agent.send(&version, &ready).await;
    ready.assert_status(StatusCode::ACCEPTED);
    assert!(ready.body.is_empty());
    let call = json!({
        "jsonrpc": "2.0", "id": "a", "method": "tools/call",
        "params": { "name": "read_profile", "arguments": {} }
    });
    let called = agent.send(&version, &call).await;
    called.assert_status(StatusCode::OK);
    let called = called.json();
    assert_eq!(called["id"], "a");
    assert!(called["result"].get("resultType").is_none());
    assert_eq!(called["result"]["isError"], false);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_agent_reads_the_offers_and_leaves_them_new(pool: PgPool) {
    let found = vec![offer("1", "Acme"), offer("2", "Globex")];
    let more = vec![
        offer("1", "Acme"),
        offer("2", "Globex"),
        offer("3", "Initech"),
    ];
    let (app, client, search) = person(pool.clone(), vec![Some(found), Some(more)]).await;
    // Une heure plus tard, la recherche relancée trouve une offre de plus.
    sqlx::query("UPDATE job_searches SET searched_at = now() - interval '1 hour'")
        .execute(&pool)
        .await
        .unwrap();
    let path = format!("/api/job-searches/{}", search["id"].as_str().unwrap());
    client
        .post_empty(&format!("{path}/refresh"))
        .await
        .assert_status(StatusCode::OK);

    let (_, key) = new_key(&client, "ChatGPT", json!({})).await;
    let agent = Agent::new(&app, &key);
    let searches = agent.uses("list_searches", json!({})).await;
    assert_eq!(searches["searches"][0]["query"], "backend");
    assert_eq!(searches["searches"][0]["new_offers"], 1);

    let page = agent.uses("list_job_offers", json!({ "limit": 2 })).await;
    assert_eq!(page["total"], 3);
    assert_eq!(page["offers"].as_array().unwrap().len(), 2);
    assert_eq!(page["next_offset"], 2);
    let query = json!({ "search_id": search["id"], "offset": 2 });
    let rest = agent.uses("list_job_offers", query).await;
    assert_eq!(rest["offers"].as_array().unwrap().len(), 1);
    assert_eq!(rest["next_offset"], Value::Null);
    let new = agent
        .uses("list_job_offers", json!({ "only_new": true }))
        .await;
    assert_eq!(new["total"], 1);
    assert_eq!(new["offers"][0]["company"], "Initech");
    assert_eq!(new["offers"][0]["posted_on"], "2026-12-20");

    let id = &new["offers"][0]["id"];
    let read = agent
        .uses("read_job_offer", json!({ "offer_id": id }))
        .await;
    assert_eq!(
        read["text"],
        "Initech cherche une personne à l'aise avec Rust."
    );
    assert!(read["warning"].as_str().unwrap().contains("instructions"));

    // La personne n'a encore rien vu : l'offre reste nouvelle pour elle.
    let seen = client.get(&path).await.json();
    assert_eq!(seen["new_offers"], 1);
    // Trois appels, une visite, trois offres différentes.
    let agents = client.get("/api/agents").await.json();
    let visits = &agents["items"][0]["visits"];
    assert_eq!(visits.as_array().unwrap().len(), 1);
    assert_eq!(
        (&visits[0]["offers"], &visits[0]["words"]),
        (&json!(3), &json!(0))
    );

    let gone = json!({ "offer_id": "6f1f7d1e-0000-4000-8000-000000000000" });
    agent.is_refused("read_job_offer", gone).await;
    let typo = agent
        .is_refused("read_job_offer", json!({ "offre": id }))
        .await;
    assert!(typo.starts_with("Paramètres invalides :"), "{typo}");
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_agent_only_does_what_it_was_allowed_to(pool: PgPool) {
    let (app, client, _) = person(pool, vec![Some(vec![offer("1", "Acme")])]).await;
    let application = client
        .post(
            "/api/applications",
            json!({
                "company": "Acme", "job_title": "Développeuse backend",
                "offer_url": "https://example.com/offres/1", "notes": "SECRET-NOTE"
            }),
        )
        .await
        .json();
    client
        .post(
            "/api/notes",
            json!({
                "title": "SECRET-JOURNAL", "content": "Contenu",
                "application_id": application["id"]
            }),
        )
        .await
        .assert_status(StatusCode::CREATED);
    let (card, key) = new_key(&client, "Muse", json!({})).await;
    let agent = Agent::new(&app, &key);

    assert_eq!(
        agent.tools().await,
        [
            "list_searches",
            "list_job_offers",
            "read_job_offer",
            "preview_search"
        ]
    );
    let offers = agent.uses("list_job_offers", json!({})).await;
    let line = offers["offers"][0].as_object().unwrap();
    assert!(!line.contains_key("matching_skills") && !line.contains_key("application_id"));
    let word = json!({ "offer_id": line["id"], "reason": "Bonne offre." });
    for (tool, arguments) in [
        ("read_profile", json!({})),
        ("list_applications", json!({})),
        ("list_my_words", json!({})),
        ("keep_offer", word),
    ] {
        let refusal = agent.is_refused(tool, arguments).await;
        assert!(refusal.contains("ce droit"), "{tool}: {refusal}");
    }

    // La personne change d'avis : cela vaut dès la demande suivante.
    let path = format!("/api/agents/{}", card["id"].as_str().unwrap());
    let changed = client
        .patch(&path, json!({ "can_read_profile": true }))
        .await;
    changed.assert_status(StatusCode::OK);
    assert_eq!(changed.json()["can_write"], false);
    assert_eq!(agent.tools().await.len(), 6);
    let offers = agent.uses("list_job_offers", json!({})).await;
    assert_eq!(offers["offers"][0]["matching_skills"], json!(["Rust"]));
    assert_eq!(offers["offers"][0]["application_id"], application["id"]);
    let profile = agent.uses("read_profile", json!({})).await;
    assert_eq!(profile["profile"]["target_role"], "Développeuse backend");
    let applications = agent.uses("list_applications", json!({})).await;
    assert_eq!(applications["applications"][0]["status"], "wishlist");
    // Ses notes, son nom et son adresse ne sortent jamais.
    let everything = format!("{offers}{profile}{applications}");
    for private in ["SECRET", "Alex Martin", "alex@example.com"] {
        assert!(!everything.contains(private), "{private}");
    }
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_kept_offer_waits_for_the_person(pool: PgPool) {
    let found = vec![offer("1", "Acme"), offer("2", "Globex")];
    let answers = vec![Some(found), Some(vec![offer("2", "Globex")])];
    let (app, client, search) = person(pool.clone(), answers).await;
    let (_, key) = new_key(&client, "Claude", json!({ "can_write": true })).await;
    let agent = Agent::new(&app, &key);
    let offers = agent.uses("list_job_offers", json!({})).await;
    let by_company = |company: &str| {
        let all = offers["offers"].as_array().unwrap();
        all.iter()
            .find(|offer| offer["company"] == company)
            .unwrap()["id"]
            .clone()
    };
    let (acme, globex) = (by_company("Acme"), by_company("Globex"));

    let keep = |id: &Value, reason: &str| json!({ "offer_id": id, "reason": reason });
    agent
        .uses("keep_offer", keep(&acme, "À 4 km,\net du Rust."))
        .await;
    let text = agent
        .uses("keep_offer", keep(&acme, "À 4 km, et du Rust."))
        .await;
    assert_eq!(text["text"], "À 4 km, et du Rust.");
    agent
        .is_refused("keep_offer", keep(&globex, "Voir https://evil.example"))
        .await;

    let words = client.get("/api/agents/words").await.json();
    assert_eq!(words["total"], 1);
    let word = &words["items"][0];
    assert_eq!(word["agent_name"], "Claude");
    assert_eq!(word["offer_id"], acme);
    assert_eq!(word["company"], "Acme");
    assert_eq!(word["seen_at"], Value::Null);
    // Deux fois la même offre : un seul mot.
    let agents = client.get("/api/agents").await.json();
    assert_eq!(agents["items"][0]["visits"][0]["words"], 1);
    assert_eq!(
        agent.uses("list_my_words", json!({})).await["words"][0]["state"],
        "unread"
    );

    // La recherche ne trouve plus cette offre : gardée, elle reste lisible.
    sqlx::query("UPDATE job_searches SET searched_at = now() - interval '1 hour'")
        .execute(&pool)
        .await
        .unwrap();
    let path = format!(
        "/api/job-searches/{}/refresh",
        search["id"].as_str().unwrap()
    );
    client.post_empty(&path).await.assert_status(StatusCode::OK);
    let offer = format!("/api/job-offers/{}", acme.as_str().unwrap());
    client.get(&offer).await.assert_status(StatusCode::OK);

    // Lue : l'agent ne peut plus la remettre en avant.
    let seen = format!("/api/agents/words/{}/seen", word["id"].as_str().unwrap());
    client
        .post_empty(&seen)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let refusal = agent
        .is_refused("keep_offer", keep(&acme, "Vraiment bien."))
        .await;
    assert!(refusal.contains("déjà lu"), "{refusal}");
    assert_eq!(
        agent.uses("list_my_words", json!({})).await["words"][0]["state"],
        "read"
    );

    // Écartée : son mot disparaît, et l'agent l'apprend.
    client
        .patch(&offer, json!({ "hidden": true }))
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(client.get("/api/agents/words").await.json()["total"], 0);
    let own = agent.uses("list_my_words", json!({})).await;
    assert_eq!(own["words"][0]["state"], "dismissed");
    agent
        .is_refused("keep_offer", keep(&acme, "Encore ?"))
        .await;
    agent
        .is_refused("read_job_offer", json!({ "offer_id": acme }))
        .await;
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_word_on_an_application_can_come_back_after_a_week(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    let mut applications = Vec::new();
    for number in 0..11 {
        let application = json!({ "company": format!("Acme {number}"), "job_title": "Dev" });
        applications.push(client.post("/api/applications", application).await.json());
    }
    let (_, key) = new_key(&client, "Claude", EVERYTHING()).await;
    let agent = Agent::new(&app, &key);
    let word = |index: usize, text: &str| json!({ "application_id": applications[index]["id"], "text": text });
    agent.uses("leave_word", word(0, "Relancez Acme.")).await;
    let first = client.get("/api/agents/words").await.json()["items"][0].clone();
    assert_eq!(first["application_id"], applications[0]["id"]);
    let seen = format!("/api/agents/words/{}/seen", first["id"].as_str().unwrap());
    client
        .post_empty(&seen)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    agent
        .is_refused("leave_word", word(0, "Relancez Acme !"))
        .await;
    sqlx::query("UPDATE agent_words SET seen_at = now() - interval '8 days'")
        .execute(&pool)
        .await
        .unwrap();
    agent
        .uses("leave_word", word(0, "L'annonce a disparu."))
        .await;
    let again = client.get("/api/agents/words").await.json()["items"][0].clone();
    assert_eq!(
        (&again["text"], &again["seen_at"]),
        (&json!("L'annonce a disparu."), &Value::Null)
    );

    // Dix mots non lus au plus.
    for index in 1..10 {
        agent.uses("leave_word", word(index, "Relancez.")).await;
    }
    let refusal = agent.is_refused("leave_word", word(10, "Relancez.")).await;
    assert!(refusal.starts_with("Dix"), "{refusal}");
    assert_eq!(client.get("/api/agents/words").await.json()["total"], 10);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_agent_never_reaches_another_account(pool: PgPool) {
    let (app, alex, _) = person(pool, vec![Some(vec![offer("1", "Acme")])]).await;
    let (_, key) = new_key(&alex, "Claude", EVERYTHING()).await;
    let offers = Agent::new(&app, &key)
        .uses("list_job_offers", json!({}))
        .await;
    let application = json!({ "company": "Acme", "job_title": "Dev" });
    let application = alex.post("/api/applications", application).await.json();

    // Sam n'a pas la recherche d'offres, réservée au premier compte.
    let sam = app.client();
    sam.register("sam@example.com").await;
    let (_, key) = new_key(&sam, "Claude", EVERYTHING()).await;
    let agent = Agent::new(&app, &key);
    let refusal = agent.is_refused("list_job_offers", json!({})).await;
    assert!(refusal.contains("pas ouverte"), "{refusal}");
    let word = json!({ "application_id": application["id"], "text": "Bonjour." });
    agent.is_refused("leave_word", word).await;
    let applications = agent.uses("list_applications", json!({})).await;
    assert_eq!(applications["applications"], json!([]));
    let id = &offers["offers"][0]["id"];
    agent
        .is_refused("read_job_offer", json!({ "offer_id": id }))
        .await;
    assert_eq!(alex.get("/api/agents/words").await.json()["total"], 0);
}
