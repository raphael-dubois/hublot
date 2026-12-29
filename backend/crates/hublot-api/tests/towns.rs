//! Les communes : proposées pendant la frappe, et reconnues dans une recherche. Une
//! réponse incomplète des services n'efface aucune offre.

mod common;

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, TestApp, TestResponse, test_config};
use hublot_api::AppState;
use hublot_core::domain::job_search::JobCriteria;
use hublot_core::domain::{ApplicationSource, JobSite};
use hublot_core::job_search::{Found, FoundOffer, OfferSource, SourceError};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};

/// Service qui donne ces réponses l'une après l'autre, et retient où il a cherché.
struct Script {
    answers: Mutex<VecDeque<Found>>,
    places: Mutex<Vec<(Option<String>, Option<i32>)>>,
}

#[async_trait]
impl OfferSource for Script {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        let place = (criteria.town_code.clone(), criteria.radius_km);
        self.places.lock().unwrap().push(place);
        Ok(self.answers.lock().unwrap().pop_front().unwrap())
    }
}

fn app(pool: PgPool, answers: Vec<Found>) -> (TestApp, Arc<Script>) {
    let script = Arc::new(Script {
        answers: Mutex::new(answers.into()),
        places: Mutex::default(),
    });
    let state = AppState::new(pool.clone(), test_config(&[])).with_offer_source(script.clone());
    (TestApp::from_state(state, pool), script)
}

fn found(companies: &[&str], partial: bool) -> Found {
    let offer = |company: &&str| FoundOffer {
        external_id: (*company).to_owned(),
        title: "Comptable".to_owned(),
        company: (*company).to_owned(),
        location: Some("Rennes".to_owned()),
        distance_km: Some(0),
        contract_type: None,
        remote_policy: None,
        salary: None,
        site: "LinkedIn".to_owned(),
        site_key: JobSite::Linkedin,
        source: ApplicationSource::Linkedin,
        url: format!("https://example.com/{company}"),
        text: String::new(),
        posted_on: None,
        exact: true,
    };
    Found {
        offers: companies.iter().map(offer).collect(),
        partial,
        ..Found::default()
    }
}

/// Tant d'offres, parues il y a `days` jours.
fn many(name: &str, count: usize, days: i64, partial: bool) -> Found {
    let names: Vec<String> = (0..count).map(|n| format!("{name} {n}")).collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let mut found = found(&names, partial);
    for offer in &mut found.offers {
        offer.posted_on = Some((OffsetDateTime::now_utc() - SignedDuration::days(days)).date());
    }
    found
}

async fn search(client: &Client, place: &str) -> TestResponse {
    let body = json!({ "query": "Comptable", "place": place });
    client.post("/api/job-searches", body).await
}

fn path(search: &Value) -> String {
    format!("/api/job-searches/{}", search["id"].as_str().unwrap())
}

/// Relance la recherche, comme si la dernière datait d'une demi-journée.
async fn refresh(app: &TestApp, client: &Client, search: &Value) -> Value {
    sqlx::query("UPDATE job_searches SET searched_at = now() - interval '13 hours'")
        .execute(&app.pool)
        .await
        .unwrap();
    let refreshed = client
        .post_empty(&format!("{}/refresh", path(search)))
        .await;
    refreshed.assert_status(StatusCode::OK);
    refreshed.json()
}

fn companies(search: &Value) -> Vec<&str> {
    let items = search["offers"].as_array().unwrap().iter();
    let mut companies: Vec<&str> = items.filter_map(|item| item["company"].as_str()).collect();
    companies.sort_unstable();
    companies
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn towns_are_suggested_to_anyone_signed_in(pool: PgPool) {
    // Même à un compte qui ne peut pas chercher d'offres.
    let app = TestApp::with_config(pool, test_config(&[("JOB_SEARCH_ACCESS", "off")]));
    let client = app.client();
    let closed = client.get("/api/towns?q=renn").await;
    closed.assert_status(StatusCode::UNAUTHORIZED);

    client.register("alex@example.com").await;
    let towns = client.get("/api/towns?q=renn").await;
    towns.assert_status(StatusCode::OK);
    let towns = towns.json();
    assert_eq!(
        towns["items"][0],
        json!({ "code": "35238", "name": "Rennes", "postal_codes": ["35000", "35200", "35700"],
                "department": "Ille-et-Vilaine", "department_code": "35" })
    );
    assert_eq!(
        client.get("/api/towns?q=saint").await.json()["items"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    for empty in ["/api/towns", "/api/towns?q=r", "/api/towns?q=%20-%20"] {
        assert_eq!(
            client.get(empty).await.json(),
            json!({ "items": [] }),
            "{empty}"
        );
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_search_saved_before_the_towns_finds_its_own(pool: PgPool) {
    let answers = vec![found(&["Acme"], false), found(&["Acme"], false)];
    let (app, script) = app(pool, answers);
    let client = app.client();
    client.register("alex@example.com").await;
    let searched = search(&client, "35000").await.json();
    assert_eq!(searched["criteria"]["place"], "Rennes");

    sqlx::query("UPDATE job_searches SET town_code = NULL, radius_km = NULL")
        .execute(&app.pool)
        .await
        .unwrap();
    let refreshed = refresh(&app, &client, &searched).await;
    assert_eq!(refreshed["criteria"], searched["criteria"]);
    let around_rennes = (Some("35238".to_owned()), Some(30));
    assert_eq!(
        *script.places.lock().unwrap(),
        [around_rennes.clone(), around_rennes]
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_incomplete_answer_keeps_the_offers_already_found(pool: PgPool) {
    let answers = vec![
        found(&["Acme", "Boréal"], false),
        // Un des services n'a pas répondu.
        found(&["Cirrus"], true),
        found(&["Acme"], false),
        found(&["Delta"], true),
    ];
    let (app, _) = app(pool, answers);
    let client = app.client();
    client.register("alex@example.com").await;
    let created = search(&client, "Rennes").await;
    created.assert_status(StatusCode::CREATED);
    let created = created.json();
    let refreshed = refresh(&app, &client, &created).await;
    assert_eq!(companies(&refreshed), ["Acme", "Boréal", "Cirrus"]);
    assert_eq!(companies(&refresh(&app, &client, &created).await), ["Acme"]);
    // D'autres critères : les offres d'avant n'y répondent pas.
    let moved = client
        .patch(&path(&created), json!({ "place": "Brest" }))
        .await;
    assert_eq!(companies(&moved.json()), ["Delta"]);
}

/// Un service qui ne répond plus pendant des semaines, une clé expirée par exemple, ne
/// laisse pas les offres s'accumuler.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn incomplete_answers_never_pile_up(pool: PgPool) {
    let answers = vec![
        many("Ancienne", 90, 20, false),
        many("Nouvelle", 30, 0, true),
        // Le service compte ses jours autrement : ce qu'il donne reste.
        many("Limite", 1, 31, true),
    ];
    let (app, _) = app(pool, answers);
    let client = app.client();
    client.register("alex@example.com").await;
    let created = search(&client, "Rennes").await.json();
    let count = |search: &Value, name: &str| {
        let found = companies(search);
        found.iter().filter(|c| c.starts_with(name)).count()
    };

    // Cent au plus, et toutes les nouvelles en sont.
    let refreshed = refresh(&app, &client, &created).await;
    assert_eq!(count(&refreshed, ""), 100);
    assert_eq!(count(&refreshed, "Nouvelle"), 30);

    // Deux semaines plus tard, les anciennes ont plus de trente jours.
    sqlx::query("UPDATE job_offers SET posted_on = posted_on - 14")
        .execute(&app.pool)
        .await
        .unwrap();
    let refreshed = refresh(&app, &client, &created).await;
    assert_eq!(count(&refreshed, "Ancienne"), 0);
    assert_eq!(count(&refreshed, "Nouvelle"), 30);
    assert_eq!(count(&refreshed, "Limite"), 1);
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM job_offers")
        .fetch_one(&app.pool)
        .await
        .unwrap();
    assert_eq!(kept, 31);
}
