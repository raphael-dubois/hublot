//! Recherches d'offres enregistrées : qui y a droit, ce qui est gardé, ce qui est
//! nouveau, ce que deux recherches partagent, et le passage d'une offre à une
//! candidature. Les alertes ont leurs tests dans `job_alerts.rs`.

mod common;

use std::sync::Arc;

use axum::http::{Method, StatusCode};
<<<<<<< HEAD
use common::{Client, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_core::domain::job_search::JobCriteria;
use hublot_core::domain::{ApplicationSource, ContractType, RemotePolicy};
use hublot_core::job_search::{Found, FoundOffer, OfferSource, SourceError};
=======
use common::offers::{Answer, Script, elsewhere, offer, state_with_offers};
use common::{Client, TestApp, TestResponse};
use hublot_core::repo::MIGRATOR;
>>>>>>> origin/main
use serde_json::{Value, json};
use sqlx::PgPool;
use time::macros::date;

<<<<<<< HEAD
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
        contract_type: Some(ContractType::Cdi),
        remote_policy: Some(RemotePolicy::Hybrid),
        salary: Some("45 000 € par an".to_owned()),
        site: "LinkedIn".to_owned(),
        source: ApplicationSource::Linkedin,
        url: format!("https://example.com/offres/{id}"),
        text: format!("{company} cherche une personne à l'aise avec Rust."),
        posted_on: Some(date!(2026 - 12 - 20)),
        exact: true,
    }
}

=======
>>>>>>> origin/main
/// Application avec un service qui donne ces réponses.
fn app(pool: PgPool, settings: &[(&str, &str)], answers: Vec<Answer>) -> (TestApp, Arc<Script>) {
    let (state, script) = state_with_offers(pool.clone(), settings, answers);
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

/// Nouvelle recherche, avec ces mots.
async fn search(client: &Client, query: &str) -> Value {
    let response = client
        .post(
            "/api/job-searches",
            json!({ "query": query, "place": "Lyon" }),
        )
        .await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

fn path(search: &Value) -> String {
    format!("/api/job-searches/{}", search["id"].as_str().unwrap())
}

async fn read(client: &Client, search: &Value) -> Value {
    let response = client.get(&path(search)).await;
    response.assert_status(StatusCode::OK);
    response.json()
}

async fn patch(client: &Client, search: &Value, change: Value) -> Value {
    let response = client.patch(&path(search), change).await;
    response.assert_status(StatusCode::OK);
    response.json()
}

/// Fait croire que les dernières recherches datent de `hours` heures.
async fn wait(app: &TestApp, hours: i32) {
    sqlx::query("UPDATE job_searches SET searched_at = now() - make_interval(hours => $1)")
        .bind(hours)
        .execute(&app.pool)
        .await
        .unwrap();
}

async fn refresh(app: &TestApp, client: &Client, search: &Value) -> TestResponse {
    wait(app, 13).await;
    client
        .post_empty(&format!("{}/refresh", path(search)))
        .await
}

/// Entreprises des offres, par ordre alphabétique.
fn companies(search: &Value) -> Vec<&str> {
    let offers = search["offers"].as_array().unwrap();
    let mut companies: Vec<&str> = offers
        .iter()
        .map(|offer| offer["company"].as_str().unwrap())
        .collect();
    companies.sort_unstable();
    companies
}

/// Celles que la personne n'a pas encore vues.
fn new_companies(search: &Value) -> Vec<&str> {
    let is_new = |company: &&str| offer_of(search, company)["is_new"] == true;
    companies(search).into_iter().filter(is_new).collect()
}

fn offer_of<'a>(search: &'a Value, company: &str) -> &'a Value {
    let offers = search["offers"].as_array().unwrap();
    let found = offers.iter().find(|offer| offer["company"] == company);
    found.unwrap_or_else(|| panic!("{company} is not there"))
}

fn offer_path(search: &Value, company: &str) -> String {
    let id = offer_of(search, company)["id"].as_str().unwrap();
    format!("/api/job-offers/{id}")
}

async fn new_offers_to_read(client: &Client) -> Value {
    let priorities = client.get("/api/priorities").await.json();
    let items = priorities["items"].as_array().unwrap().iter();
    let offers = items.filter(|item| item["kind"] == "offers");
    offers.map(|item| item["new_offers"].clone()).collect()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_search_keeps_its_offers(pool: PgPool) {
    let answer = Some(vec![offer("1", "Acme"), offer("2", "Boréal")]);
    let (app, script) = app(pool, &[], vec![answer]);
    let client = owner(&app).await;
    assert_eq!(
        client.get("/api/job-searches").await.json(),
        json!({ "access": "open", "la_bonne_alternance": false, "items": [], "total": 0 })
    );

    let found = search(&client, "Développeuse backend").await;
    let (id, at) = (found["id"].clone(), found["searched_at"].clone());
    assert_eq!(found["created_at"], at);
    let summary = json!({
        "id": id, "name": "Développeuse backend",
        "criteria": { "query": "Développeuse backend", "place": "Lyon", "town_code": "69123",
                      "radius_km": 30, "contract_type": null, "posted_within_days": 30,
                      "sites": [] },
        "domain": null, "alerts": true, "new_offers": 0, "searched_at": at,
        "refresh_due": false, "truncated": false, "created_at": at
    });
    assert_eq!(
        client.get("/api/job-searches").await.json()["items"],
        json!([summary])
    );
    assert_eq!(companies(&found), ["Acme", "Boréal"]);
    let shown = json!({
        "id": offer_of(&found, "Acme")["id"], "title": "Développeuse backend",
        "company": "Acme", "location": "Lyon", "distance_km": 4, "contract_type": "cdi",
        "remote_policy": "hybrid", "salary": "45 000 € par an", "site": "LinkedIn",
        "site_key": "linkedin", "url": "https://example.com/offres/1",
        "posted_on": "2026-12-20", "exact": true, "is_new": false, "hidden": false,
        "skills": ["Rust"], "application_id": null
    });
    assert_eq!(offer_of(&found, "Acme"), &shown);

    // Le texte n'est donné qu'avec l'offre ouverte.
    let mut open = shown;
    open["text"] = json!("Acme cherche une personne à l'aise avec Rust.");
    assert_eq!(client.get(&offer_path(&found, "Acme")).await.json(), open);

    // Relire la page ne demande rien au service. Relancer aussitôt la même recherche,
    // ou l'envoyer deux fois d'un double clic, non plus.
    assert_eq!(read(&client, &found).await, found);
    let again = client
        .post_empty(&format!("{}/refresh", path(&found)))
        .await;
    assert_eq!(again.json(), found);
    assert_eq!(search(&client, "Développeuse backend").await, found);
    assert_eq!(script.asked().len(), 1);

    // Une demi-journée plus tard, il est temps de chercher de nouveau.
    wait(&app, 13).await;
    assert_eq!(read(&client, &found).await["refresh_due"], true);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_request_is_checked_before_asking_the_service(pool: PgPool) {
    let (app, script) = app(pool, &[], vec![Some(Vec::new())]);
    let client = owner(&app).await;
    let known = search(&client, "Comptable").await;
    for (body, field) in [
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
        (json!({ "query": "dev", "sites": ["minitel"] }), "sites"),
        (json!({ "query": "dev", "name": "a".repeat(61) }), "name"),
        (json!({ "query": "dev", "alerts": "oui" }), "alerts"),
    ] {
        for refused in [
            client.post("/api/job-searches", body.clone()).await,
            client.patch(&path(&known), body).await,
        ] {
            refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
            let details = &refused.json()["error"]["details"];
            assert!(details.get(field).is_some(), "{field}: {details}");
        }
    }
    // Les mots cherchés ne sont obligatoires qu'à la création.
    let refused = client.post("/api/job-searches", json!({})).await;
    refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(refused.json()["error"]["details"]["query"].is_string());
    client
        .patch(&path(&known), json!({}))
        .await
        .assert_status(StatusCode::OK);

    let unknown = "/api/job-searches/4a1c9c0e-6c5f-4c55-9f5b-0d4a5a2f7d10";
    for missing in [
        client.get(unknown).await,
        client.patch(unknown, json!({ "query": "dev" })).await,
        client.delete(unknown).await,
        client.post_empty(&format!("{unknown}/refresh")).await,
        client.post_empty(&format!("{unknown}/seen")).await,
        client.get("/api/job-searches/pas-un-identifiant").await,
    ] {
        missing.assert_status(StatusCode::NOT_FOUND);
    }
    assert_eq!(script.asked(), ["Comptable"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_account_keeps_ten_searches(pool: PgPool) {
    let (app, script) = app(pool, &[], vec![Some(Vec::new()); 11]);
    let client = owner(&app).await;
    for i in 1..=10 {
        search(&client, &format!("Métier {i}")).await;
    }
    let refused = client
        .post("/api/job-searches", json!({ "query": "Métier 11" }))
        .await;
    refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(refused.json()["error"]["details"]["name"].is_string());
    assert_eq!(script.asked().len(), 10);

    let list = client.get("/api/job-searches").await.json();
    assert_eq!(list["total"], 10);
    let first = &list["items"][0];
    assert_eq!(first["name"], "Métier 1", "the oldest comes first");
    client
        .delete(&path(first))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    search(&client, "Métier 11").await;
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn new_offers_wait_until_the_search_is_open(pool: PgPool) {
    let first = vec![offer("1", "Acme"), offer("2", "Boréal")];
    let mut close = offer("4", "Delta");
    close.exact = false;
    let second = vec![offer("1", "Acme"), offer("3", "Cirrus"), close];
    let (app, _) = app(pool, &[], vec![Some(first), Some(second)]);
    let client = owner(&app).await;
    let before = search(&client, "Développeuse backend").await;
    assert!(new_companies(&before).is_empty());
    assert_eq!(new_offers_to_read(&client).await, json!([]));

    let after = refresh(&app, &client, &before).await;
    after.assert_status(StatusCode::OK);
    let after = after.json();
    // « Boréal » n'est plus en ligne, « Acme » garde son identifiant.
    assert_eq!(companies(&after), ["Acme", "Cirrus", "Delta"]);
    assert_eq!(after["truncated"], true, "the service said there are more");
    assert_eq!(offer_path(&after, "Acme"), offer_path(&before, "Acme"));
    assert_eq!(new_companies(&after), ["Cirrus", "Delta"]);
    // Une offre proche ne mérite pas de déranger.
    assert_eq!(after["new_offers"], 1);
    assert_eq!(new_offers_to_read(&client).await, json!([1]));

    client
        .post_empty(&format!("{}/seen", path(&after)))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let seen = read(&client, &after).await;
    assert!(new_companies(&seen).is_empty());
    assert_eq!(seen["new_offers"], 0);
    assert_eq!(new_offers_to_read(&client).await, json!([]));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_new_criteria_search_again(pool: PgPool) {
    let answers = vec![
        Some(vec![offer("1", "Acme")]),
        Some(vec![offer("2", "Boréal")]),
        Some(vec![offer("3", "Cirrus")]),
        Some(vec![offer("4", "Delta")]),
    ];
    let (app, script) = app(pool, &[], answers);
    let client = owner(&app).await;
    let found = search(&client, "Comptable").await;

    // Un nom, une alerte, ou les mêmes critères : rien à demander.
    let named = patch(
        &client,
        &found,
        json!({ "name": "  Mon alternance ", "alerts": false }),
    )
    .await;
    assert_eq!(named["name"], "Mon alternance");
    assert_eq!(named["alerts"], false);
    let same = patch(
        &client,
        &found,
        json!({ "query": "Comptable", "sites": [] }),
    )
    .await;
    assert_eq!(same, named);
    assert_eq!(script.asked().len(), 1);

    // Le reste ne change pas : le nom, l'alerte, le lieu.
    let linkedin = patch(&client, &found, json!({ "sites": ["linkedin"] })).await;
    assert_eq!(companies(&linkedin), ["Boréal"]);
    assert!(
        new_companies(&linkedin).is_empty(),
        "the person is watching"
    );
    assert_eq!(linkedin["criteria"]["sites"], json!(["linkedin"]));
    assert_eq!(linkedin["criteria"]["place"], "Lyon");
    assert_eq!(linkedin["name"], "Mon alternance");
    assert_eq!(linkedin["alerts"], false);
    assert_eq!(script.last().sites.len(), 1);

    // Le lieu, la commune et la distance vont ensemble : en envoyer un remplace les trois.
    let around = json!({ "place": "Rennes", "town_code": "35238", "radius_km": 20 });
    let around = patch(&client, &found, around).await;
    assert_eq!(around["criteria"]["radius_km"], 20);
    let anywhere = patch(&client, &found, json!({ "place": null })).await;
    assert_eq!(anywhere["criteria"]["town_code"], Value::Null);
    assert_eq!(anywhere["criteria"]["radius_km"], Value::Null);
    assert_eq!(anywhere["criteria"]["sites"], json!(["linkedin"]));
    assert_eq!(companies(&anywhere), ["Delta"]);
    assert_eq!(script.asked().len(), 4);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_search_without_a_name_is_called_by_its_words(pool: PgPool) {
    let (app, _) = app(pool, &[], vec![Some(Vec::new()); 3]);
    let client = owner(&app).await;
    let long = "Métier ".repeat(17);
    let named = client
        .post(
            "/api/job-searches",
            json!({ "query": long, "name": " ", "alerts": false }),
        )
        .await
        .json();
    assert_eq!(
        named["name"],
        "Métier ".repeat(17)[..]
            .chars()
            .take(60)
            .collect::<String>()
    );
    assert_eq!(named["alerts"], false);

    // Le nom suit les mots, tant que la personne n'en a pas choisi un autre.
    let changed = patch(
        &client,
        &named,
        json!({ "query": "Comptable", "name": "Comptable" }),
    )
    .await;
    assert_eq!(changed["name"], "Comptable");
    let changed = patch(&client, &named, json!({ "query": "Data analyst" })).await;
    assert_eq!(changed["name"], "Data analyst");
    let chosen = patch(&client, &named, json!({ "name": "Plan B" })).await;
    assert_eq!(chosen["name"], "Plan B");
    let reset = patch(&client, &named, json!({ "name": null })).await;
    assert_eq!(reset["name"], "Data analyst");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_outage_changes_nothing(pool: PgPool) {
    let answers = vec![Some(vec![offer("1", "Acme")]), None, None, None];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let found = search(&client, "Développeuse backend").await;

    let down = refresh(&app, &client, &found).await;
    let created = client
        .post("/api/job-searches", json!({ "query": "Comptable" }))
        .await;
    let change = json!({ "query": "Comptable", "name": "Plan B", "alerts": false });
    let changed = client.patch(&path(&found), change).await;
    for refused in [down, created, changed] {
        refused.assert_status(StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(refused.error_code(), "JOB_SEARCH_UNAVAILABLE");
        // Le détail technique reste dans les journaux.
        assert!(!String::from_utf8_lossy(&refused.body).contains("outage"));
    }

    let kept = read(&client, &found).await;
    assert_eq!(kept["offers"], found["offers"]);
    assert_eq!(kept["name"], "Développeuse backend");
    assert_eq!(kept["alerts"], true);
    assert_eq!(kept["refresh_due"], true, "the outage is not a search");
    assert_eq!(client.get("/api/job-searches").await.json()["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_offer_found_by_two_searches_is_kept_once(pool: PgPool) {
    let mut from_rennes = offer("1", "Acme");
    from_rennes.location = Some("Betton et une autre ville".to_owned());
    from_rennes.distance_km = Some(9);
    from_rennes.exact = false;
    let answers = vec![
        Some(vec![offer("9", "Zéphyr")]),
        Some(vec![from_rennes.clone(), offer("8", "Yole")]),
        Some(vec![offer("1", "Acme"), offer("9", "Zéphyr")]),
        Some(vec![from_rennes, offer("8", "Yole"), offer("2", "Boréal")]),
    ];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let lyon = search(&client, "Développeuse").await;
    let rennes = search(&client, "Développeuse Rennes").await;

    // Déjà vue dans la seconde recherche, elle n'est pas nouvelle dans la première.
    let lyon = refresh(&app, &client, &lyon).await.json();
    assert_eq!(companies(&lyon), ["Acme", "Zéphyr"]);
    assert!(new_companies(&lyon).is_empty());

    // Une seule offre, que chaque recherche situe à sa façon.
    assert_eq!(offer_path(&lyon, "Acme"), offer_path(&rennes, "Acme"));
    let rennes = read(&client, &rennes).await;
    for (search, place, distance, exact) in [
        (&lyon, "Lyon", 4, true),
        (&rennes, "Betton et une autre ville", 9, false),
    ] {
        let acme = offer_of(search, "Acme");
        assert_eq!(acme["location"], place);
        assert_eq!(acme["distance_km"], distance);
        assert_eq!(acme["exact"], exact);
    }

    // Suivie dans l'une, elle l'est dans l'autre.
    client
        .post_empty(&format!("{}/application", offer_path(&lyon, "Acme")))
        .await
        .assert_status(StatusCode::CREATED);
    let after = refresh(&app, &client, &rennes).await.json();
    assert!(offer_of(&after, "Acme")["application_id"].is_string());
    assert_eq!(new_companies(&after), ["Boréal"]);

    // La recherche supprimée emporte ce qu'elle seule avait trouvé.
    client
        .delete(&path(&after))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    for (company, status) in [
        ("Acme", StatusCode::OK),
        ("Boréal", StatusCode::NOT_FOUND),
        ("Yole", StatusCode::NOT_FOUND),
    ] {
        client
            .get(&offer_path(&after, company))
            .await
            .assert_status(status);
    }
    assert_eq!(companies(&read(&client, &lyon).await), ["Acme", "Zéphyr"]);
    client
        .get(&path(&after))
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_new_offer_counts_once_and_is_seen_everywhere(pool: PgPool) {
    let mut copy = elsewhere("7", "Cirrus");
    copy.text = "Le même poste, écrit autrement.".to_owned();
    let answers = vec![
        Some(Vec::new()),
        Some(Vec::new()),
        Some(vec![offer("1", "Acme"), offer("2", "Cirrus")]),
        Some(vec![offer("1", "Acme"), copy, offer("3", "Delta")]),
    ];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let first = search(&client, "Développeuse").await;
    let second = search(&client, "Développeuse backend").await;
    refresh(&app, &client, &first).await;
    let second = refresh(&app, &client, &second).await.json();
    assert_eq!(new_companies(&second), ["Acme", "Cirrus", "Delta"]);
    // Acme est la même offre dans les deux recherches ; Cirrus y a deux annonces.
    assert_eq!(new_offers_to_read(&client).await, json!([4]));

    let seen = client.post_empty(&format!("{}/seen", path(&first))).await;
    seen.assert_status(StatusCode::NO_CONTENT);
    let second = read(&client, &second).await;
    assert_eq!(new_companies(&second), ["Delta"]);
    assert_eq!(second["new_offers"], 1);
    assert_eq!(new_offers_to_read(&client).await, json!([1]));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_hidden_offer_stays_away_from_every_search(pool: PgPool) {
    let mut other_site = elsewhere("9", "Acme");
    other_site.text = "Le même poste, écrit autrement.".to_owned();
    let all = || Some(vec![offer("1", "Acme"), offer("2", "Boréal")]);
    let answers = vec![
        all(),
        Some(vec![other_site.clone(), offer("2", "Boréal")]),
        all(),
        Some(vec![other_site, offer("1", "Acme"), offer("2", "Boréal")]),
    ];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let first = search(&client, "Développeuse").await;
    let second = search(&client, "Développeuse backend").await;
    let acme = offer_path(&first, "Acme");

    let hidden = client.patch(&acme, json!({ "hidden": true })).await;
    hidden.assert_status(StatusCode::OK);
    assert_eq!(hidden.json()["hidden"], true);
    for search in [&first, &second] {
        assert_eq!(companies(&read(&client, search).await), ["Boréal"]);
    }
    // Un clic de trop se rattrape, partout.
    client.patch(&acme, json!({ "hidden": false })).await;
    for search in [&first, &second] {
        assert_eq!(companies(&read(&client, search).await), ["Acme", "Boréal"]);
    }

    // Elle ne revient ni à la recherche suivante, ni dans une autre, ni par un autre site,
    // même quand la recherche où elle a été écartée n'existe plus.
    client.patch(&acme, json!({ "hidden": true })).await;
    let after = refresh(&app, &client, &first).await.json();
    assert_eq!(companies(&after), ["Boréal"]);
    for search in [&first, &second] {
        client
            .delete(&path(search))
            .await
            .assert_status(StatusCode::NO_CONTENT);
    }
    let third = search(&client, "Développeuse Rust").await;
    assert_eq!(companies(&third), ["Boréal"]);
    let texts: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT offer_text FROM job_offers WHERE hidden")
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
    let found = search(&client, "Développeuse backend").await;
    let application = format!("{}/application", offer_path(&found, "Acme"));

    let created = client.post_empty(&application).await;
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
    let again = client.post_empty(&application).await;
    again.assert_status(StatusCode::OK);
    assert_eq!(again.json()["id"], created["id"]);
    assert_eq!(client.get("/api/applications").await.json()["total"], 1);
    let list = read(&client, &found).await;
    assert_eq!(offer_of(&list, "Acme")["application_id"], created["id"]);
    assert_eq!(offer_of(&list, "Boréal")["application_id"], Value::Null);

    // La candidature supprimée, l'offre peut être suivie de nouveau.
    client
        .delete(&format!(
            "/api/applications/{}",
            created["id"].as_str().unwrap()
        ))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let list = read(&client, &found).await;
    assert_eq!(offer_of(&list, "Acme")["application_id"], Value::Null);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_search_is_for_the_first_account_by_default(pool: PgPool) {
    let (app, script) = app(pool, &[], vec![Some(vec![offer("1", "Acme")])]);
    let stranger = app.client();
    let id = "/api/job-searches/4a1c9c0e-6c5f-4c55-9f5b-0d4a5a2f7d10";
    for refused in [
        stranger.get("/api/job-searches").await,
        stranger.post("/api/job-searches", json!({})).await,
        stranger.get(id).await,
        stranger.patch(id, json!({})).await,
        stranger.delete(id).await,
        stranger.post_empty(&format!("{id}/refresh")).await,
        stranger.post_empty(&format!("{id}/seen")).await,
    ] {
        refused.assert_status(StatusCode::UNAUTHORIZED);
    }

    let client = owner(&app).await;
    search(&client, "Développeuse").await;
    let guest = app.client();
    guest.register("sam@example.com").await;
    assert_eq!(
        guest.get("/api/job-searches").await.json(),
        json!({ "access": "reserved", "la_bonne_alternance": false, "items": [], "total": 0 })
    );
    // L'accès passe avant tout le reste : l'identifiant, puis la saisie.
    for refused in [
        guest.post("/api/job-searches", json!({})).await,
        guest.get(id).await,
        guest.patch(id, json!({ "query": "" })).await,
        guest.post_empty(&format!("{id}/refresh")).await,
    ] {
        refused.assert_status(StatusCode::FORBIDDEN);
        assert_eq!(refused.error_code(), "JOB_SEARCH_RESERVED");
    }
    assert_eq!(script.asked().len(), 1);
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
                client.get("/api/job-searches").await.json()["access"],
                access,
                "{setting}: {email}"
            );
        }
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn searches_belong_to_one_account(pool: PgPool) {
    let everyone = [("JOB_SEARCH_ACCESS", "everyone")];
    let answers = vec![Some(vec![offer("1", "Acme")]); 2];
    let (app, script) = app(pool, &everyone, answers);
    let alice = owner(&app).await;
    let found = search(&alice, "Développeuse").await;
    let bob = app.client();
    bob.register("bob@example.com").await;
    assert_eq!(bob.get("/api/job-searches").await.json()["total"], 0);

    let (search_path, offer) = (path(&found), offer_path(&found, "Acme"));
    for refused in [
        bob.get(&search_path).await,
        bob.patch(&search_path, json!({ "name": "À moi" })).await,
        bob.patch(&search_path, json!({ "query": "Comptable" }))
            .await,
        bob.post_empty(&format!("{search_path}/refresh")).await,
        bob.post_empty(&format!("{search_path}/seen")).await,
        bob.delete(&search_path).await,
        bob.get(&offer).await,
        bob.patch(&offer, json!({ "hidden": true })).await,
        bob.post_empty(&format!("{offer}/application")).await,
    ] {
        refused.assert_status(StatusCode::NOT_FOUND);
    }
    assert_eq!(script.asked().len(), 1);

    // La même offre, trouvée par deux comptes : écartée dans l'un, elle reste dans l'autre.
    let bobs = search(&bob, "Développeuse").await;
    bob.patch(&offer_path(&bobs, "Acme"), json!({ "hidden": true }))
        .await
        .assert_status(StatusCode::OK);
    bob.delete(&path(&bobs)).await;
    assert_eq!(read(&alice, &found).await, found);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_searches_leave_with_the_account(pool: PgPool) {
    let answers = vec![Some(vec![offer("1", "Acme")]), Some(Vec::new())];
    let (app, _) = app(pool, &[], answers);
    let client = owner(&app).await;
    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["job_searches"], json!([]));
    assert_eq!(export["notifications"], json!([]));
    let found = search(&client, "Développeuse backend").await;
    search(&client, "Comptable").await;

    let export = client.get("/api/account/export").await.json();
    let searches = export["job_searches"].as_array().unwrap();
    assert_eq!(searches.len(), 2);
    let mut first = searches[0].clone();
    let text = first["offers"][0]["text"].take();
    assert!(text.as_str().unwrap().contains("Rust"));
    first["offers"][0].as_object_mut().unwrap().remove("text");
    assert_eq!(first, found, "the same search, and the text of its offers");

    client
        .request(
            Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM job_offers) + (SELECT count(*) FROM job_searches) \
         + (SELECT count(*) FROM job_search_offers) + (SELECT count(*) FROM notifications)",
    )
    .fetch_one(&app.pool)
    .await
    .unwrap();
    assert_eq!(left, 0);
}

/// La base d'avant : une recherche par compte, et des offres qui en dépendaient toutes.
#[sqlx::test(migrations = false)]
async fn the_search_saved_before_becomes_the_first_one(pool: PgPool) {
    MIGRATOR.run_to(14, &pool).await.unwrap();
    sqlx::raw_sql(
        "INSERT INTO users (id, email, display_name) VALUES \
           ('00000000-0000-4000-8000-000000000001', 'alex@example.com', 'Alex'), \
           ('00000000-0000-4000-8000-000000000002', 'sam@example.com', 'Sam'); \
         INSERT INTO profiles (user_id) SELECT id FROM users; \
         INSERT INTO job_searches (user_id, query, place, town_code, radius_km, contract_type, \
           posted_within_days, truncated, searched_at, sites) VALUES \
           ('00000000-0000-4000-8000-000000000001', 'Comptabilité', 'Rennes', '35238', 20, \
             'cdi', 7, true, '2026-12-25 08:00Z', '{linkedin}'); \
         INSERT INTO job_offers (id, user_id, external_id, title, company, location, site, \
           site_key, source, url, offer_text, posted_on, exact, seen, hidden, found_at, \
           distance_km) VALUES \
           ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', \
             'a', 'Comptable', 'Acme', 'Betton', 'LinkedIn', 'linkedin', 'linkedin', \
             'https://example.com/a', 'Texte', '2026-12-24', true, false, false, now(), 9), \
           ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', \
             'b', 'Technicien', 'Boréal', NULL, 'LinkedIn', 'linkedin', 'linkedin', \
             'https://example.com/b', '', NULL, false, true, true, now(), NULL);",
    )
    .execute(&pool)
    .await
    .unwrap();
    MIGRATOR.run(&pool).await.unwrap();

    let (state, _) = state_with_offers(
        pool.clone(),
        &[],
        vec![Some(vec![elsewhere("c", "Boréal"), offer("d", "Cirrus")])],
    );
    let account = "00000000-0000-4000-8000-000000000001".parse().unwrap();
    let searches = hublot_core::job_search::details(&pool, account)
        .await
        .unwrap();
    let [first] = &searches[..] else {
        panic!("one search is expected: {searches:?}");
    };
    let first = serde_json::to_value(first).unwrap();
    assert_eq!(first["name"], "Comptabilité");
    assert_eq!(first["alerts"], true);
    assert_eq!(first["new_offers"], 1);
    assert_eq!(first["searched_at"], "2026-12-25T08:00:00Z");
    assert_eq!(first["created_at"], first["searched_at"]);
    assert_eq!(
        first["criteria"],
        json!({ "query": "Comptabilité", "place": "Rennes", "town_code": "35238", "radius_km": 20,
                "contract_type": "cdi", "posted_within_days": 7,
                "sites": ["linkedin"] })
    );
    assert_eq!(companies(&first), ["Acme"], "the other one is still hidden");
    let acme = offer_of(&first, "Acme");
    assert_eq!(acme["id"], "00000000-0000-4000-8000-00000000000a");
    assert_eq!(acme["location"], "Betton");
    assert_eq!(acme["distance_km"], 9);
    assert_eq!(acme["exact"], true);

    // Le compte sans recherche n'en gagne pas, et une nouvelle s'ajoute à la première.
    let id = hublot_core::job_search::create(
        &pool,
        state.job_offers.as_ref(),
        account,
        &serde_json::from_value::<hublot_core::domain::job_search::JobSearchInput>(
            json!({ "query": "Paie" }),
        )
        .unwrap()
        .create()
        .unwrap(),
    )
    .await
    .unwrap();
    let list = hublot_core::repo::job_search::list(&pool, account)
        .await
        .unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[1].id, id);
    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM job_searches")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(total, 2);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn development_uses_invented_offers(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = owner(&app).await;
    let found = search(&client, "Développeuse backend").await;
    assert!(found["offers"].as_array().unwrap().len() > 3);
    let detail = client.get(&offer_path(&found, "Atelier Nova")).await;
    assert!(
        detail.json()["text"]
            .as_str()
            .unwrap()
            .contains("Offre de démonstration")
    );
}
