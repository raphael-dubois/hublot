//! Recherche d'offres d'emploi : qui y a droit, ce qui est gardé, ce qui est
//! nouveau, et le passage d'une offre à une candidature. Le service est remplacé
//! par des réponses choisies ; son client a ses tests dans `hublot-core`.

mod common;

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::{Method, StatusCode};
use chrono::NaiveDate;
use common::{Client, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_core::domain::job_search::JobCriteria;
use hublot_core::domain::{ApplicationSource, ContractType, JobSite, RemotePolicy};
use hublot_core::job_search::{Found, FoundOffer, OfferSource, SourceError};
use serde_json::{Value, json};
use sqlx::PgPool;

/// Service qui donne ces réponses l'une après l'autre (`None` : une panne), et
/// retient ce qui lui est demandé.
#[derive(Default)]
struct Script {
    answers: Mutex<VecDeque<Option<Vec<FoundOffer>>>>,
    asked: Mutex<Vec<JobCriteria>>,
}

#[async_trait]
impl OfferSource for Script {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        self.asked.lock().unwrap().push(criteria.clone());
        let answer = self.answers.lock().unwrap().pop_front();
        let offers = answer
            .expect("the service is asked more often than expected")
            .ok_or_else(|| SourceError("simulated outage".to_owned()))?;
        Ok(Found {
            truncated: offers.len() > 2,
            offers,
            ..Found::default()
        })
    }
}

impl Script {
    fn asked(&self) -> usize {
        self.asked.lock().unwrap().len()
    }
}

fn offer(id: &str, company: &str) -> FoundOffer {
    FoundOffer {
        external_id: id.to_owned(),
        title: "Développeuse backend".to_owned(),
        company: company.to_owned(),
        location: Some("Lyon".to_owned()),
        distance_km: Some(4),
        contract_type: Some(ContractType::Cdi),
        remote_policy: Some(RemotePolicy::Hybrid),
        salary: Some("45 000 € par an".to_owned()),
        site: "LinkedIn".to_owned(),
        site_key: JobSite::Linkedin,
        source: ApplicationSource::Linkedin,
        url: format!("https://example.com/offres/{id}"),
        text: format!("{company} cherche une personne à l'aise avec Rust."),
        posted_on: NaiveDate::from_ymd_opt(2026, 12, 20),
        exact: true,
    }
}

/// Application avec un service qui donne ces réponses.
fn app(
    pool: PgPool,
    settings: &[(&str, &str)],
    answers: Vec<Option<Vec<FoundOffer>>>,
) -> (TestApp, Arc<Script>) {
    let script = Arc::new(Script {
        answers: Mutex::new(answers.into()),
        ..Script::default()
    });
    let state =
        AppState::new(pool.clone(), test_config(settings)).with_offer_source(script.clone());
    (TestApp::from_state(state, pool), script)
}

/// Premier compte du serveur, dont le profil cite Rust.
async fn owner(app: &TestApp) -> Client {
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put("/api/profile", json!({ "skills": ["Rust", "Docker"] }))
        .await
        .assert_status(StatusCode::OK);
    client
}

async fn search(client: &Client) -> TestResponse {
    client
        .put(
            "/api/job-search",
            json!({ "query": "Développeuse backend", "place": "Lyon" }),
        )
        .await
}

/// Fait croire que la dernière recherche date de `hours` heures.
async fn wait(app: &TestApp, hours: i32) {
    sqlx::query("UPDATE job_searches SET searched_at = now() - make_interval(hours => $1)")
        .bind(hours)
        .execute(&app.pool)
        .await
        .unwrap();
}

async fn refresh(app: &TestApp, client: &Client) -> TestResponse {
    wait(app, 13).await;
    client.post_empty("/api/job-search/refresh").await
}

fn companies(search: &Value) -> Vec<&str> {
    let items = search["items"].as_array().unwrap();
    items
        .iter()
        .map(|item| item["company"].as_str().unwrap())
        .collect()
}

fn id_of(search: &Value, company: &str) -> String {
    let items = search["items"].as_array().unwrap();
    let item = items.iter().find(|item| item["company"] == company);
    item.unwrap()["id"].as_str().unwrap().to_owned()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_search_keeps_its_offers(pool: PgPool) {
    let answer = Some(vec![offer("1", "Acme"), offer("2", "Boréal")]);
    let (app, script) = app(pool, &[], vec![answer]);
    let client = owner(&app).await;
    assert_eq!(
        client.get("/api/job-search").await.json(),
        json!({ "access": "open", "criteria": null, "domain": null, "searched_at": null,
                "refresh_due": false, "truncated": false, "items": [], "total": 0 })
    );

    let found = search(&client).await;
    found.assert_status(StatusCode::OK);
    let found = found.json();
    assert_eq!(found["total"], 2);
    assert_eq!(
        found["criteria"],
        json!({ "query": "Développeuse backend", "place": "Lyon", "town_code": "69123",
                "radius_km": 30, "contract_type": null, "posted_within_days": 30, "sites": [] })
    );
    assert_eq!(found["refresh_due"], false);
    assert_eq!(found["truncated"], false);
    let id = id_of(&found, "Acme");
    let shown = json!({
        "id": id, "title": "Développeuse backend", "company": "Acme", "location": "Lyon",
        "distance_km": 4, "contract_type": "cdi", "remote_policy": "hybrid",
        "salary": "45 000 € par an", "site": "LinkedIn", "site_key": "linkedin",
        "url": "https://example.com/offres/1", "posted_on": "2026-12-20",
        "exact": true, "is_new": false, "hidden": false, "skills": ["Rust"],
        "application_id": null
    });
    let items = found["items"].as_array().unwrap();
    assert!(items.contains(&shown), "{items:#?}");

    // Le texte n'est donné qu'avec l'offre ouverte.
    let mut open = shown;
    open["text"] = json!("Acme cherche une personne à l'aise avec Rust.");
    assert_eq!(
        client.get(&format!("/api/job-offers/{id}")).await.json(),
        open
    );

    // Relire la page ne demande rien au service, et relancer aussitôt la même
    // recherche non plus.
    assert_eq!(client.get("/api/job-search").await.json(), found);
    assert_eq!(search(&client).await.json(), found);
    assert_eq!(script.asked(), 1);

    // Une demi-journée plus tard, il est temps de chercher de nouveau.
    wait(&app, 13).await;
    assert_eq!(
        client.get("/api/job-search").await.json()["refresh_due"],
        true
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn criteria_are_checked_before_asking_the_service(pool: PgPool) {
    let (app, script) = app(pool, &[], Vec::new());
    let client = owner(&app).await;
    for (body, field) in [
        (json!({}), "query"),
        (json!({ "query": "  " }), "query"),
        (
            json!({ "query": "dev", "posted_within_days": 90 }),
            "posted_within_days",
        ),
        (
            json!({ "query": "dev", "contract_type": "stage" }),
            "contract_type",
        ),
        (json!({ "query": "dev", "radius_km": 15 }), "radius_km"),
        (
            json!({ "query": "dev", "place": "Lyon", "town_code": "69999" }),
            "town_code",
        ),
    ] {
        let refused = client.put("/api/job-search", body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        let details = &refused.json()["error"]["details"];
        assert!(details.get(field).is_some(), "{field}: {details}");
    }
    // Rien à relancer avant une première recherche.
    client
        .post_empty("/api/job-search/refresh")
        .await
        .assert_status(StatusCode::NOT_FOUND);
    assert_eq!(script.asked(), 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn new_offers_are_announced_until_the_page_is_open(pool: PgPool) {
    let first = vec![offer("1", "Acme"), offer("2", "Boréal")];
    let mut close = offer("4", "Delta");
    close.exact = false;
    let second = vec![offer("1", "Acme"), offer("3", "Cirrus"), close];
    let (app, _) = app(pool, &[], vec![Some(first), Some(second)]);
    let client = owner(&app).await;
    let before = search(&client).await.json();
    assert_eq!(
        client.get("/api/priorities").await.json(),
        json!({ "items": [] })
    );

    let after = refresh(&app, &client).await.json();
    // « Boréal » n'est plus en ligne, « Acme » garde son identifiant.
    assert_eq!(companies(&after).len(), 3);
    assert_eq!(after["truncated"], true, "the service said there are more");
    assert_eq!(id_of(&after, "Acme"), id_of(&before, "Acme"));
    let new: Vec<&str> = after["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["is_new"] == true)
        .map(|item| item["company"].as_str().unwrap())
        .collect();
    assert_eq!(new, ["Cirrus", "Delta"]);
    // Une offre proche ne mérite pas de déranger.
    assert_eq!(
        client.get("/api/priorities").await.json()["items"],
        json!([{ "kind": "offers", "application": null, "real_interview": null, "skill": null,
                 "date": null, "new_offers": 1 }])
    );

    client
        .post_empty("/api/job-search/seen")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let seen = client.get("/api/job-search").await.json();
    let items = seen["items"].as_array().unwrap();
    assert!(items.iter().all(|item| item["is_new"] == false));
    assert_eq!(
        client.get("/api/priorities").await.json(),
        json!({ "items": [] })
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_outage_leaves_the_last_offers(pool: PgPool) {
    let (app, _) = app(pool, &[], vec![Some(vec![offer("1", "Acme")]), None]);
    let client = owner(&app).await;
    search(&client).await.assert_status(StatusCode::OK);

    let down = refresh(&app, &client).await;
    down.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(down.error_code(), "JOB_SEARCH_UNAVAILABLE");
    // Le détail technique reste dans les journaux.
    assert!(!String::from_utf8_lossy(&down.body).contains("outage"));

    let kept = client.get("/api/job-search").await.json();
    assert_eq!(companies(&kept), ["Acme"]);
    assert_eq!(kept["refresh_due"], true, "the outage is not a search");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_hidden_offer_stays_away(pool: PgPool) {
    let mut elsewhere = offer("9", "Acme");
    elsewhere.site = "HelloWork".to_owned();
    let answers = vec![
        Some(vec![offer("1", "Acme"), offer("2", "Boréal")]),
        Some(vec![offer("1", "Acme"), elsewhere, offer("2", "Boréal")]),
    ];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let found = search(&client).await.json();
    let path = format!("/api/job-offers/{}", id_of(&found, "Acme"));

    let hidden = client.patch(&path, json!({ "hidden": true })).await;
    hidden.assert_status(StatusCode::OK);
    assert_eq!(hidden.json()["hidden"], true);
    let list = client.get("/api/job-search").await.json();
    assert_eq!(companies(&list), ["Boréal"]);

    // Un clic de trop se rattrape.
    client
        .patch(&path, json!({ "hidden": false }))
        .await
        .assert_status(StatusCode::OK);
    let list = client.get("/api/job-search").await.json();
    assert_eq!(companies(&list).len(), 2);

    // Elle ne revient pas à la recherche suivante, même par un autre site.
    client.patch(&path, json!({ "hidden": true })).await;
    let after = refresh(&app, &client).await.json();
    assert_eq!(companies(&after), ["Boréal"]);
    let texts: Vec<String> = sqlx::query_scalar("SELECT offer_text FROM job_offers WHERE hidden")
        .fetch_all(&app.pool)
        .await
        .unwrap();
    assert_eq!(texts, [""], "only its identity is kept");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_offer_becomes_an_application_once(pool: PgPool) {
    let (app, _) = app(
        pool,
        &[],
        vec![Some(vec![offer("1", "Acme"), offer("2", "Boréal")])],
    );
    let client = owner(&app).await;
    let found = search(&client).await.json();
    let path = format!("/api/job-offers/{}/application", id_of(&found, "Acme"));

    let created = client.post_empty(&path).await;
    created.assert_status(StatusCode::CREATED);
    let created = created.json();
    for (field, value) in [
        ("company", json!("Acme")),
        ("job_title", json!("Développeuse backend")),
        ("status", json!("wishlist")),
        ("source", json!("linkedin")),
        ("contract_type", json!("cdi")),
        ("remote_policy", json!("hybrid")),
        ("location", json!("Lyon")),
        ("salary", json!("45 000 € par an")),
        ("offer_url", json!("https://example.com/offres/1")),
        (
            "offer_text",
            json!("Acme cherche une personne à l'aise avec Rust."),
        ),
        // Hublot la lit ensuite tout seul.
        ("analysis_todo", json!(true)),
    ] {
        assert_eq!(created[field], value, "{field}");
    }

    // Un second clic ne crée pas de doublon.
    let again = client.post_empty(&path).await;
    again.assert_status(StatusCode::OK);
    assert_eq!(again.json()["id"], created["id"]);
    assert_eq!(client.get("/api/applications").await.json()["total"], 1);

    let tracked = |search: &Value| -> Vec<Value> {
        let items = search["items"].as_array().unwrap();
        items
            .iter()
            .map(|item| item["application_id"].clone())
            .collect()
    };
    let list = client.get("/api/job-search").await.json();
    assert!(tracked(&list).contains(&created["id"]));
    assert!(tracked(&list).contains(&Value::Null), "the other one");

    // La candidature supprimée, l'offre peut être suivie de nouveau.
    let application = format!("/api/applications/{}", created["id"].as_str().unwrap());
    client
        .delete(&application)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let list = client.get("/api/job-search").await.json();
    assert_eq!(tracked(&list), [Value::Null, Value::Null]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_search_is_for_the_first_account_by_default(pool: PgPool) {
    let (app, script) = app(pool, &[], Vec::new());
    app.client()
        .get("/api/job-search")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    owner(&app).await;
    let guest = app.client();
    guest.register("sam@example.com").await;

    assert_eq!(
        guest.get("/api/job-search").await.json(),
        json!({ "access": "reserved", "criteria": null, "domain": null, "searched_at": null,
                "refresh_due": false, "truncated": false, "items": [], "total": 0 })
    );
    let refresh = guest.post_empty("/api/job-search/refresh").await;
    for refused in [search(&guest).await, refresh] {
        refused.assert_status(StatusCode::FORBIDDEN);
        assert_eq!(refused.error_code(), "JOB_SEARCH_RESERVED");
    }
    assert_eq!(script.asked(), 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_owner_chooses_who_can_search(pool: PgPool) {
    for (setting, first, second) in [
        ("everyone", "open", "open"),
        ("off", "off", "off"),
        ("Sam@Example.com", "reserved", "open"),
    ] {
        sqlx::query("DELETE FROM users")
            .execute(&pool)
            .await
            .unwrap();
        let (app, _) = app(pool.clone(), &[("JOB_SEARCH_ACCESS", setting)], Vec::new());
        for (email, access) in [("alex@example.com", first), ("sam@example.com", second)] {
            let client = app.client();
            client.register(email).await;
            assert_eq!(
                client.get("/api/job-search").await.json()["access"],
                access,
                "{setting}: {email}"
            );
        }
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn offers_belong_to_one_account(pool: PgPool) {
    let everyone = [("JOB_SEARCH_ACCESS", "everyone")];
    let (app, _) = app(pool, &everyone, vec![Some(vec![offer("1", "Acme")])]);
    let alice = owner(&app).await;
    let found = search(&alice).await.json();
    let bob = app.client();
    bob.register("bob@example.com").await;

    assert_eq!(bob.get("/api/job-search").await.json()["total"], 0);
    let path = format!("/api/job-offers/{}", id_of(&found, "Acme"));
    let track = bob.post_empty(&format!("{path}/application")).await;
    let hide = bob.patch(&path, json!({ "hidden": true })).await;
    for refused in [bob.get(&path).await, track, hide] {
        refused.assert_status(StatusCode::NOT_FOUND);
    }
    bob.post_empty("/api/job-search/seen").await;
    assert_eq!(alice.get("/api/job-search").await.json(), found);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_search_leaves_with_the_account(pool: PgPool) {
    let (app, _) = app(pool, &[], vec![Some(vec![offer("1", "Acme")])]);
    let client = owner(&app).await;
    assert_eq!(
        client.get("/api/account/export").await.json()["job_search"],
        Value::Null
    );
    search(&client).await;

    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["job_search"]["query"], "Développeuse backend");
    let offers = export["job_search"]["offers"].as_array().unwrap();
    assert_eq!(offers.len(), 1);
    assert_eq!(offers[0]["company"], "Acme");
    assert!(offers[0]["text"].as_str().unwrap().contains("Rust"));

    client
        .request(
            Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM job_offers) + (SELECT count(*) FROM job_searches)",
    )
    .fetch_one(&app.pool)
    .await
    .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn development_uses_invented_offers(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = owner(&app).await;
    let found = search(&client).await;
    found.assert_status(StatusCode::OK);
    let found = found.json();
    assert!(found["total"].as_u64().unwrap() > 3);
    let detail = client
        .get(&format!(
            "/api/job-offers/{}",
            id_of(&found, "Atelier Nova")
        ))
        .await;
    assert!(
        detail.json()["text"]
            .as_str()
            .unwrap()
            .contains("Offre de démonstration")
    );
}
