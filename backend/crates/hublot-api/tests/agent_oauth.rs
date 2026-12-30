//! Un agent demande l'accès, la personne répond, l'agent échange son code (OAuth 2.1).
//! Chaque façon de tricher est essayée ici : mauvais site de retour, code volé, jeton
//! rejoué.

mod common;

use std::sync::Arc;

use async_trait::async_trait;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::agents::Agent;
use common::{Client, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_core::agents::directory::ClientDirectory;
use hublot_core::repo::MIGRATOR;
use serde_json::{Value, json};
use sqlx::PgPool;

const CLAUDE: &str = "https://claude.ai/client.json";
const BACK: &str = "https://claude.ai/api/mcp/auth_callback";
/// Exemple de la RFC 7636.
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

/// Le site de Claude, avec sa fiche.
struct ClaudeSite;

#[async_trait]
impl ClientDirectory for ClaudeSite {
    async fn read(&self, address: &str) -> Result<String, String> {
        if address != CLAUDE {
            return Err("absent".to_owned());
        }
        let page = json!({
            "client_id": CLAUDE,
            "client_name": "Claude",
            "redirect_uris": [BACK, "http://localhost/callback"],
            "token_endpoint_auth_method": "none"
        });
        Ok(page.to_string())
    }
}

/// Application, et une personne connectée.
async fn start(pool: PgPool) -> (TestApp, Client) {
    let state =
        AppState::new(pool.clone(), test_config(&[])).with_agent_directory(Arc::new(ClaudeSite));
    let app = TestApp::from_state(state, pool);
    let client = app.client();
    client.register("alex@example.com").await;
    (app, client)
}

fn encode(fields: &[(&str, &str)]) -> String {
    serde_urlencoded::to_string(fields).unwrap()
}

/// Adresse d'une demande de Claude, avec ces champs en plus ou à la place.
fn authorize_path(changes: &[(&str, &str)]) -> String {
    let mut fields = vec![
        ("response_type", "code"),
        ("client_id", CLAUDE),
        ("redirect_uri", BACK),
        ("state", "xyz"),
        ("scope", "offers words offline_access"),
        ("code_challenge", CHALLENGE),
        ("code_challenge_method", "S256"),
        ("resource", "http://localhost:5173/mcp"),
    ];
    fields.retain(|(name, _)| !changes.iter().any(|(changed, _)| changed == name));
    fields.extend_from_slice(changes);
    format!("/oauth/authorize?{}", encode(&fields))
}

fn location(response: &TestResponse) -> &str {
    response.assert_status(StatusCode::SEE_OTHER);
    response.headers[header::LOCATION].to_str().unwrap()
}

/// Champ d'une adresse.
fn field(address: &str, name: &str) -> Option<String> {
    let query = address.split_once('?')?.1;
    let fields: Vec<(String, String)> = serde_urlencoded::from_str(query).unwrap();
    fields
        .into_iter()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value)
}

/// Demande signée que reçoit la page d'accord.
async fn ask(client: &Client, changes: &[(&str, &str)]) -> String {
    let response = client.get(&authorize_path(changes)).await;
    let address = location(&response);
    assert!(
        address.starts_with("http://localhost:5173/app/agents/accept?request="),
        "{address}"
    );
    field(address, "request").unwrap()
}

/// La personne accepte. Renvoie le code.
async fn accept(client: &Client, request: &str, rights: Value) -> String {
    let mut body = rights;
    body["request"] = json!(request);
    let accepted = client.post("/api/agents/requests/accept", body).await;
    accepted.assert_status(StatusCode::OK);
    let accepted = accepted.json();
    let address = accepted["redirect_to"].as_str().unwrap();
    assert_eq!(field(address, "state").as_deref(), Some("xyz"));
    assert_eq!(
        field(address, "iss").as_deref(),
        Some("http://localhost:5173")
    );
    field(address, "code").unwrap()
}

async fn token(app: &TestApp, fields: &[(&str, &str)]) -> TestResponse {
    let request = Request::post("/oauth/token")
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(Body::from(encode(fields)))
        .unwrap();
    let response = app.client().send(request).await;
    if response.status != StatusCode::INTERNAL_SERVER_ERROR {
        assert_eq!(response.headers[header::CACHE_CONTROL], "no-store");
    }
    response
}

/// Échange un code, avec ces champs en plus ou à la place.
async fn exchange(app: &TestApp, code: &str, changes: &[(&str, &str)]) -> TestResponse {
    let mut fields = vec![
        ("grant_type", "authorization_code"),
        ("client_id", CLAUDE),
        ("code", code),
        ("redirect_uri", BACK),
        ("code_verifier", VERIFIER),
        ("resource", "http://localhost:5173/mcp"),
    ];
    fields.retain(|(name, _)| !changes.iter().any(|(changed, _)| changed == name));
    fields.extend_from_slice(changes);
    token(app, &fields).await
}

async fn renew(app: &TestApp, tokens: &Value) -> TestResponse {
    let refresh = tokens["refresh_token"].as_str().unwrap();
    let fields = [
        ("grant_type", "refresh_token"),
        ("client_id", CLAUDE),
        ("refresh_token", refresh),
    ];
    token(app, &fields).await
}

fn refused(response: &TestResponse, error: &str) {
    response.assert_status(StatusCode::BAD_REQUEST);
    assert_eq!(response.json()["error"], error);
}

/// Statut d'une demande faite avec ces jetons.
async fn visit(app: &TestApp, tokens: &Value) -> StatusCode {
    let agent = Agent::new(app, tokens["access_token"].as_str().unwrap());
    agent.ask("tools/list", json!({})).await.status
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn claude_enters_with_the_agreement_of_the_person(pool: PgPool) {
    let (app, client) = start(pool).await;
    let request = ask(&client, &[]).await;
    let shown = client
        .post("/api/agents/requests/read", json!({ "request": request }))
        .await;
    shown.assert_status(StatusCode::OK);
    assert_eq!(
        shown.json(),
        json!({
            "name": "Claude", "host": "claude.ai",
            "can_write": true, "can_read_profile": false, "known": null
        })
    );
    // La lire n'enregistre rien.
    assert_eq!(client.get("/api/agents").await.json()["total"], 0);

    // La personne donne moins que demandé, et choisit le nom.
    let rights = json!({ "name": "Mon Claude", "can_write": false, "can_read_profile": true });
    let code = accept(&client, &request, rights).await;
    let tokens = exchange(&app, &code, &[]).await;
    tokens.assert_status(StatusCode::OK);
    let tokens = tokens.json();
    assert_eq!(tokens["token_type"], "Bearer");
    assert_eq!(tokens["expires_in"], 3600);
    assert_eq!(tokens["scope"], "offers profile");
    let agent = Agent::new(&app, tokens["access_token"].as_str().unwrap());
    agent.uses("read_profile", json!({})).await;
    let card = client.get("/api/agents").await.json()["items"][0].clone();
    assert_eq!(
        (&card["name"], &card["host"]),
        (&json!("Mon Claude"), &json!("claude.ai"))
    );

    // Le renouvellement ne vaut pas comme accès, ni l'accès comme renouvellement.
    let swapped = json!({
        "access_token": tokens["refresh_token"], "refresh_token": tokens["access_token"]
    });
    assert_eq!(visit(&app, &swapped).await, StatusCode::UNAUTHORIZED);
    refused(&renew(&app, &swapped).await, "invalid_grant");

    // Coupé, il ne peut ni entrer, ni redemander un accès.
    let path = format!("/api/agents/{}/revoke", card["id"].as_str().unwrap());
    client.post_empty(&path).await.assert_status(StatusCode::OK);
    assert_eq!(visit(&app, &tokens).await, StatusCode::UNAUTHORIZED);
    refused(&renew(&app, &tokens).await, "invalid_grant");
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_refusal_goes_back_to_the_agent(pool: PgPool) {
    let (app, client) = start(pool).await;
    let request = ask(&client, &[]).await;
    let refusal = client
        .post("/api/agents/requests/refuse", json!({ "request": request }))
        .await;
    refusal.assert_status(StatusCode::OK);
    assert_eq!(
        refusal.json()["redirect_to"],
        format!("{BACK}?error=access_denied&state=xyz&iss=http%3A%2F%2Flocalhost%3A5173")
    );
    assert_eq!(client.get("/api/agents").await.json()["total"], 0);

    // Une demande inventée, ou lue sans être connecté, ne mène à rien.
    for request in ["", "abc.def"] {
        let forged = json!({ "request": request, "can_write": true });
        let forged = client.post("/api/agents/requests/accept", forged).await;
        forged.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(forged.json()["error"]["details"]["request"].is_string());
    }
    for action in ["read", "accept", "refuse"] {
        app.client()
            .post(
                &format!("/api/agents/requests/{action}"),
                json!({ "request": request }),
            )
            .await
            .assert_status(StatusCode::UNAUTHORIZED);
    }
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_unknown_address_never_receives_anything(pool: PgPool) {
    let (_, client) = start(pool).await;
    for changes in [
        &[("redirect_uri", "https://evil.example/")][..],
        &[("client_id", "https://evil.example/client.json")],
        &[("client_id", "inventé")],
        &[("client_id", CLAUDE), ("client_id", CLAUDE)],
    ] {
        let response = client.get(&authorize_path(changes)).await;
        response.assert_status(StatusCode::BAD_REQUEST);
        assert!(!response.headers.contains_key(header::LOCATION));
        let text = String::from_utf8_lossy(&response.body);
        assert!(
            text.starts_with("Hublot ne reconnaît pas cette demande"),
            "{text}"
        );
    }
    // Connue, l'adresse reçoit l'erreur.
    let wrong = client.get(&authorize_path(&[("code_challenge", "")])).await;
    let address = location(&wrong);
    assert!(address.starts_with(BACK));
    assert_eq!(field(address, "error").as_deref(), Some("invalid_request"));
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_stolen_code_is_useless(pool: PgPool) {
    let (app, client) = start(pool.clone()).await;
    let request = ask(&client, &[]).await;
    let code = accept(&client, &request, json!({ "can_write": true })).await;
    let other = "x".repeat(43);
    for (error, changes) in [
        ("invalid_grant", ("code_verifier", other.as_str())),
        ("invalid_grant", ("code_verifier", "")),
        ("invalid_grant", ("client_id", "autre")),
        (
            "invalid_grant",
            ("redirect_uri", "https://claude.ai/ailleurs"),
        ),
        ("invalid_grant", ("code", "inventé")),
        ("invalid_client", ("client_id", "")),
        (
            "invalid_target",
            ("resource", "https://ailleurs.example/mcp"),
        ),
        ("unsupported_grant_type", ("grant_type", "password")),
    ] {
        refused(&exchange(&app, &code, &[changes]).await, error);
    }
    let tokens = exchange(&app, &code, &[]).await;
    tokens.assert_status(StatusCode::OK);
    let tokens = tokens.json();
    assert_eq!(visit(&app, &tokens).await, StatusCode::OK);
    // Présenté une seconde fois, il coupe tout ce qu'il avait donné.
    refused(&exchange(&app, &code, &[]).await, "invalid_grant");
    assert_eq!(visit(&app, &tokens).await, StatusCode::UNAUTHORIZED);

    // Trop tard, il ne vaut plus rien.
    let request = ask(&client, &[]).await;
    let code = accept(&client, &request, json!({})).await;
    sqlx::query("UPDATE agent_secrets SET expires_at = now() - interval '1 second'")
        .execute(&pool)
        .await
        .unwrap();
    refused(&exchange(&app, &code, &[]).await, "invalid_grant");
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn a_refresh_token_works_once(pool: PgPool) {
    let (app, client) = start(pool.clone()).await;
    let request = ask(&client, &[]).await;
    let code = accept(&client, &request, json!({})).await;
    let first = exchange(&app, &code, &[]).await.json();
    let second = renew(&app, &first).await;
    second.assert_status(StatusCode::OK);
    let second = second.json();
    assert_ne!(first["refresh_token"], second["refresh_token"]);
    // La réponse s'est perdue : l'agent peut la redemander aussitôt.
    renew(&app, &first).await.assert_status(StatusCode::OK);
    assert_eq!(visit(&app, &second).await, StatusCode::OK);

    // Bien plus tard, c'est que quelqu'un l'a copié : tout l'accord tombe.
    sqlx::query("UPDATE agent_secrets SET used_at = used_at - interval '5 minutes'")
        .execute(&pool)
        .await
        .unwrap();
    refused(&renew(&app, &first).await, "invalid_grant");
    refused(&renew(&app, &second).await, "invalid_grant");
    assert_eq!(visit(&app, &second).await, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn two_exchanges_at_once_give_a_single_access(pool: PgPool) {
    let (app, client) = start(pool.clone()).await;
    let request = ask(&client, &[]).await;
    let code = accept(&client, &request, json!({})).await;
    let (one, two) = tokio::join!(exchange(&app, &code, &[]), exchange(&app, &code, &[]));
    let accepted = [&one, &two]
        .into_iter()
        .filter(|response| response.status == StatusCode::OK)
        .count();
    assert_eq!(accepted, 1);
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM agent_secrets")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0, "a code used twice cuts what it gave");
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn the_same_agent_accepted_again_stays_one_agent(pool: PgPool) {
    let (app, client) = start(pool).await;
    let web = ask(&client, &[]).await;
    let code = accept(
        &client,
        &web,
        json!({ "name": "Claude", "can_write": true }),
    )
    .await;
    let on_the_web = exchange(&app, &code, &[]).await.json();

    // Le même programme, cette fois sur l'ordinateur de la personne.
    let local = "http://localhost:51234/callback";
    let request = ask(&client, &[("redirect_uri", local)]).await;
    let shown = client
        .post("/api/agents/requests/read", json!({ "request": request }))
        .await;
    let shown = shown.json();
    assert_eq!(shown["host"], "localhost");
    assert_eq!(shown["known"]["name"], "Claude");
    let code = accept(&client, &request, json!({ "can_read_profile": true })).await;
    let changes = [("redirect_uri", local)];
    let on_the_computer = exchange(&app, &code, &changes).await.json();

    let agents = client.get("/api/agents").await.json();
    assert_eq!(agents["total"], 1);
    let card = &agents["items"][0];
    assert_eq!(
        (&card["can_write"], &card["can_read_profile"]),
        (&json!(false), &json!(true))
    );
    for tokens in [&on_the_web, &on_the_computer] {
        assert_eq!(visit(&app, tokens).await, StatusCode::OK);
    }
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_agent_without_a_published_page_registers_first(pool: PgPool) {
    let (app, client) = start(pool).await;
    let register = async |body: Value| app.client().post("/oauth/register", body).await;
    let page = json!({
        "client_name": "Mon programme",
        "redirect_uris": ["http://127.0.0.1:3000/retour"],
        "grant_types": ["authorization_code"],
        "token_endpoint_auth_method": "client_secret_basic"
    });
    let registered = register(page).await;
    registered.assert_status(StatusCode::CREATED);
    let registered = registered.json();
    assert_eq!(registered["token_endpoint_auth_method"], "none");
    assert!(registered.get("client_secret").is_none());
    let id = registered["client_id"].as_str().unwrap();

    let local = "http://127.0.0.1:4567/retour";
    let identity = [("client_id", id), ("redirect_uri", local)];
    let request = ask(&client, &identity).await;
    let shown = client
        .post("/api/agents/requests/read", json!({ "request": request }))
        .await;
    assert_eq!(shown.json()["name"], "Mon programme");
    let code = accept(&client, &request, json!({})).await;
    let tokens = exchange(&app, &code, &identity).await;
    tokens.assert_status(StatusCode::OK);
    assert_eq!(visit(&app, &tokens.json()).await, StatusCode::OK);

    let evil = json!({ "client_name": "x", "redirect_uris": ["http://evil.example/"] });
    refused(&register(evil).await, "invalid_redirect_uri");
    refused(&register(json!([])).await, "invalid_client_metadata");
    let wrong_verb = client.request(Method::GET, "/oauth/token", None).await;
    wrong_verb.assert_status(StatusCode::METHOD_NOT_ALLOWED);
}
