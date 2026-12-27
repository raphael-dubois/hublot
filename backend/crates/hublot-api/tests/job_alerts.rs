//! Alertes et notifications : ce qu'un passage de la tâche de fond relance, ce qu'il
//! annonce, quand il se tait, et ce que la personne lit ensuite. Chaque test choisit
//! l'heure du passage.

mod common;

use std::sync::Arc;
use std::time::Duration;

use axum::http::StatusCode;
use common::offers::{Answer, Script, elsewhere, offer, state_with_offers};
use common::{Client, TestApp};
use hublot_api::AppState;
use hublot_api::alerts::{self, Report};
use hublot_core::job_search::FoundOffer;
use hublot_core::repo;
use serde_json::{Value, json};
use sqlx::PgPool;
use time::format_description::well_known::Rfc3339;
use time::{Date, Month, OffsetDateTime, SignedDuration, Time};

const EVERYONE: &[(&str, &str)] = &[("JOB_SEARCH_ACCESS", "everyone")];
const NOTHING: Report = Report {
    searches: 0,
    notifications: 0,
};

struct Setup {
    app: TestApp,
    state: AppState,
    script: Arc<Script>,
    client: Client,
}

/// Premier compte du serveur, face à un service qui donne ces réponses.
async fn setup(pool: PgPool, settings: &[(&str, &str)], answers: Vec<Answer>) -> Setup {
    let (state, script) = state_with_offers(pool.clone(), settings, answers);
    let app = TestApp::from_state(state.clone(), pool);
    let client = app.client();
    client.register("alex@example.com").await;
    Setup {
        app,
        state,
        script,
        client,
    }
}

impl Setup {
    /// Un passage à cette heure, sans attente entre deux recherches.
    async fn pass(&self, now: OffsetDateTime) -> Report {
        alerts::pass(&self.state, now, Duration::ZERO)
            .await
            .unwrap()
    }

    async fn search(&self, query: &str) -> Value {
        let response = self
            .client
            .post("/api/job-searches", json!({ "query": query }))
            .await;
        response.assert_status(StatusCode::CREATED);
        response.json()
    }

    async fn notifications(&self) -> Value {
        notifications(&self.client).await
    }
}

async fn notifications(client: &Client) -> Value {
    let response = client.get("/api/notifications").await;
    response.assert_status(StatusCode::OK);
    response.json()
}

fn read(notifications: &Value, field: &str) -> Vec<String> {
    let items = notifications["items"].as_array().unwrap();
    let texts = items.iter().map(|item| item[field].as_str().unwrap());
    texts.map(str::to_owned).collect()
}

fn path(search: &Value) -> String {
    format!("/api/job-searches/{}", search["id"].as_str().unwrap())
}

/// Demain à 13 h ou 14 h à Paris : toute recherche faite aujourd'hui est à refaire.
fn tomorrow() -> OffsetDateTime {
    OffsetDateTime::now_utc().replace_time(Time::from_hms(12, 0, 0).unwrap())
        + SignedDuration::days(1)
}

/// Une offre parue ce jour de décembre.
fn on(day: u32, id: &str, company: &str) -> FoundOffer {
    FoundOffer {
        posted_on: Date::from_calendar_date(2026, Month::December, day.try_into().unwrap()).ok(),
        ..offer(id, company)
    }
}

/// Une liste coupée laisse voir une annonce plus ancienne quand une autre s'en va : elle
/// apparaît, mais elle n'est pas nouvelle.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_older_offer_that_takes_a_free_place_is_not_new(pool: PgPool) {
    // À partir de trois offres, ce faux service dit en connaître d'autres.
    let kept = || vec![on(18, "2", "Boréal"), on(15, "3", "Cirrus")];
    let first = [vec![on(20, "1", "Acme")], kept()].concat();
    let revealed = vec![on(15, "4", "Delta"), on(12, "5", "Éole")];
    let second = [kept(), revealed].concat();
    let third = [vec![on(21, "6", "Fjord")], kept()].concat();
    let setup = setup(pool, &[], vec![Some(first), Some(second), Some(third)]).await;
    let search = setup.search("Comptabilité").await;

    let quiet = Report {
        searches: 1,
        notifications: 0,
    };
    assert_eq!(setup.pass(tomorrow()).await, quiet);
    let detail = setup.client.get(&path(&search)).await.json();
    let offers = detail["offers"].as_array().unwrap();
    assert_eq!(offers.len(), 4);
    assert!(offers.iter().all(|offer| offer["is_new"] == false));

    let news = Report {
        searches: 1,
        notifications: 1,
    };
    assert_eq!(setup.pass(tomorrow() + SignedDuration::days(1)).await, news);
    assert_eq!(
        read(&setup.notifications().await, "title"),
        ["Une nouvelle offre pour « Comptabilité »"]
    );
}

/// Une nouvelle que la personne n'a pas vue le reste, même quand elle devient la plus
/// ancienne de la liste.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_new_offer_stays_new_until_it_is_seen(pool: PgPool) {
    let first = vec![
        on(18, "1", "Acme"),
        on(17, "2", "Boréal"),
        on(16, "3", "Cirrus"),
    ];
    let second = [vec![on(20, "4", "Delta")], first.clone()].concat();
    let third = vec![
        on(22, "5", "Éole"),
        on(21, "6", "Fjord"),
        on(20, "4", "Delta"),
    ];
    let fourth = third.clone();
    let answers = [first, second, third, fourth].map(Some).to_vec();
    let setup = setup(pool, &[], answers).await;
    let search = setup.search("Comptabilité").await;
    for day in 0..3 {
        setup.pass(tomorrow() + SignedDuration::days(day)).await;
    }
    let detail = setup.client.get(&path(&search)).await.json();
    assert_eq!(detail["new_offers"], 3);
    assert_eq!(
        read(&setup.notifications().await, "title"),
        ["3 nouvelles offres pour « Comptabilité »"]
    );
}

/// Une liste pleine des offres d'un seul jour ne cache pas les suivantes.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn offers_of_the_same_day_are_still_new(pool: PgPool) {
    let first = vec![
        on(20, "1", "Acme"),
        on(20, "2", "Boréal"),
        on(20, "3", "Cirrus"),
    ];
    let second = [first.clone(), vec![on(20, "4", "Delta")]].concat();
    let setup = setup(pool, &[], vec![Some(first), Some(second)]).await;
    setup.search("Comptabilité").await;
    assert_eq!(setup.pass(tomorrow()).await.notifications, 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn new_offers_give_one_notification(pool: PgPool) {
    let mut close = offer("4", "Delta");
    close.exact = false;
    let mut far = offer("2", "Boréal");
    far.title = "Comptable général (H/F)".to_owned();
    far.distance_km = Some(9);
    far.posted_on = far
        .posted_on
        .and_then(|day| day.checked_add(SignedDuration::days(1)));
    let first = vec![offer("1", "Acme")];
    let second = vec![offer("1", "Acme"), far, offer("3", "Cirrus"), close];
    let setup = setup(pool, &[], vec![Some(first), Some(second)]).await;
    let search = setup.search("Comptabilité").await;
    assert_eq!(
        setup.notifications().await,
        json!({ "items": [], "unread": 0 })
    );

    let done = Report {
        searches: 1,
        notifications: 1,
    };
    assert_eq!(setup.pass(tomorrow()).await, done);
    let found = setup.notifications().await;
    assert_eq!(found["unread"], 1);
    let notification = &found["items"][0];
    let link = format!("/app/offers?search={}", search["id"].as_str().unwrap());
    for (field, value) in [
        ("kind", json!("new_offers")),
        ("title", json!("2 nouvelles offres pour « Comptabilité »")),
        // Ni l'offre déjà vue, ni celle qui s'approche seulement.
        (
            "body",
            json!("Comptable général chez Boréal, à 9 km, et une autre."),
        ),
        ("link", json!(link)),
        ("read_at", Value::Null),
    ] {
        assert_eq!(notification[field], value, "{field}");
    }
    let list = setup.client.get("/api/job-searches").await.json();
    assert_eq!(list["items"][0]["new_offers"], 2);

    // Ouvrir la recherche lit aussi sa notification.
    setup
        .client
        .post_empty(&format!("{}/seen", path(&search)))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let after = setup.notifications().await;
    assert_eq!(after["unread"], 0);
    assert!(after["items"][0]["read_at"].is_string());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_unread_notification_is_replaced(pool: PgPool) {
    let day = |ids: &[&str]| -> Answer { Some(ids.iter().map(|id| offer(id, id)).collect()) };
    let answers = vec![
        day(&[]),
        day(&["Acme"]),
        day(&["Acme"]),
        day(&["Acme", "Boréal"]),
        day(&["Acme", "Boréal", "Cirrus"]),
        day(&["Boréal"]),
    ];
    let setup = setup(pool, &[], answers).await;
    setup.search("Dev").await;

    let mut now = tomorrow();
    setup.pass(now).await;
    let first = setup.notifications().await["items"][0]["id"].clone();
    // Rien de neuf : ni doublon, ni rappel.
    now += SignedDuration::days(1);
    assert_eq!(setup.pass(now).await.notifications, 0);
    assert_eq!(setup.notifications().await["items"][0]["id"], first);

    // Une autre arrive : la notification compte les deux, et prend la place de l'ancienne.
    now += SignedDuration::days(1);
    assert_eq!(setup.pass(now).await.notifications, 1);
    let second = setup.notifications().await;
    assert_eq!(second["unread"], 1);
    assert_eq!(read(&second, "title"), ["2 nouvelles offres pour « Dev »"]);
    assert_eq!(
        read(&second, "body"),
        ["Développeuse backend chez Boréal, à 4 km, et une autre."]
    );
    assert_ne!(second["items"][0]["id"], first, "worth showing again");

    // Lue, elle reste ; la suivante s'ajoute.
    let ids = json!({ "ids": [second["items"][0]["id"]] });
    setup
        .client
        .post("/api/notifications/read", ids)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    now += SignedDuration::days(1);
    setup.pass(now).await;
    let third = setup.notifications().await;
    assert_eq!(third["unread"], 1);
    assert_eq!(
        read(&third, "title"),
        [
            "3 nouvelles offres pour « Dev »",
            "2 nouvelles offres pour « Dev »"
        ]
    );

    // Des offres qui s'en vont n'annoncent rien.
    now += SignedDuration::days(1);
    assert_eq!(setup.pass(now).await.notifications, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_offer_is_announced_once_whatever_finds_it(pool: PgPool) {
    let mut copy = elsewhere("9", "Acme");
    copy.text = "Le même poste, écrit autrement.".to_owned();
    let answers = vec![
        Some(Vec::new()),
        Some(Vec::new()),
        Some(Vec::new()),
        Some(vec![offer("1", "Acme")]),
        Some(vec![copy]),
        Some(vec![offer("1", "Acme"), offer("2", "Boréal")]),
    ];
    let setup = setup(pool, &[], answers).await;
    for query in ["Première", "Deuxième", "Troisième"] {
        setup.search(query).await;
    }
    assert_eq!(
        setup.pass(tomorrow()).await,
        Report {
            searches: 3,
            notifications: 2
        }
    );
    let mut titles = read(&setup.notifications().await, "title");
    titles.sort_unstable();
    assert_eq!(
        titles,
        [
            "2 nouvelles offres pour « Troisième »",
            "Une nouvelle offre pour « Première »"
        ]
    );
    let bodies = read(&setup.notifications().await, "body").join(" ");
    assert!(bodies.contains("Boréal, à 4 km, et une autre."), "{bodies}");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_outage_stops_the_pass_and_the_others_go_first_next_time(pool: PgPool) {
    let answers = vec![
        Some(vec![offer("1", "Acme")]),
        Some(Vec::new()),
        None,
        Some(vec![offer("2", "Boréal")]),
        None,
    ];
    let setup = setup(pool, &[], answers).await;
    let first = setup.search("Première").await;
    setup.search("Seconde").await;

    let now = tomorrow();
    assert_eq!(setup.pass(now).await, NOTHING);
    assert_eq!(setup.script.asked().len(), 3, "the second one waits");
    assert_eq!(setup.notifications().await["unread"], 0);
    let kept = setup.client.get(&path(&first)).await.json();
    assert_eq!(kept["offers"], first["offers"]);
    assert_eq!(kept["searched_at"], first["searched_at"]);

    // Un quart d'heure plus tard, une demande que le service refuse toujours ne bloque
    // pas les autres.
    let later = now + SignedDuration::minutes(15);
    assert_eq!(setup.pass(later).await.notifications, 1);
    assert_eq!(setup.script.asked()[3..], ["Seconde", "Première"]);
    assert_eq!(
        read(&setup.notifications().await, "title"),
        ["Une nouvelle offre pour « Seconde »"]
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn alerts_leave_twice_a_day_and_never_at_night(pool: PgPool) {
    let setup = setup(pool, &[], vec![Some(Vec::new()), Some(Vec::new())]).await;
    let search = setup.search("Dev").await;
    let quiet = setup.search("Sans alerte").await;
    setup
        .client
        .patch(&path(&quiet), json!({ "alerts": false }))
        .await
        .assert_status(StatusCode::OK);
    let id = search["id"].as_str().unwrap();

    // Heure de Paris, en hiver puis en été.
    for (last, now, due) in [
        ("2030-01-10T20:00:00Z", "2030-01-11T05:59:00Z", false),
        ("2030-01-10T20:00:00Z", "2030-01-11T07:30:00Z", true),
        ("2030-01-10T18:00:00Z", "2030-01-11T06:00:00Z", true),
        ("2030-01-11T06:05:00Z", "2030-01-11T17:30:00Z", false),
        ("2030-01-11T06:05:00Z", "2030-01-11T17:35:00Z", true),
        ("2030-01-11T06:05:00Z", "2030-01-11T19:49:00Z", true),
        ("2030-01-11T06:05:00Z", "2030-01-11T19:51:00Z", false),
        ("2030-01-11T06:05:00Z", "2030-01-12T02:00:00Z", false),
        ("2030-07-10T12:00:00Z", "2030-07-11T04:59:00Z", false),
        ("2030-07-10T12:00:00Z", "2030-07-11T05:00:00Z", true),
        ("2030-07-10T12:00:00Z", "2030-07-11T18:51:00Z", false),
    ] {
        let moment = |text: &str| OffsetDateTime::parse(text, &Rfc3339).unwrap();
        sqlx::query("UPDATE job_searches SET searched_at = $1")
            .bind(moment(last))
            .execute(&setup.app.pool)
            .await
            .unwrap();
        sqlx::query("UPDATE users SET last_visit_at = $1")
            .bind(moment(last))
            .execute(&setup.app.pool)
            .await
            .unwrap();
        let found = repo::job_search::list_due(&setup.app.pool, moment(now))
            .await
            .unwrap();
        let found: Vec<String> = found.iter().map(|(_, id)| id.to_string()).collect();
        let expected: &[&str] = if due { &[id] } else { &[] };
        assert_eq!(found, expected, "last search {last}, now {now}");
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_accounts_that_may_search_have_alerts(pool: PgPool) {
    let answers = vec![Some(Vec::new()), Some(Vec::new()), Some(Vec::new())];
    let setup = setup(pool.clone(), EVERYONE, answers).await;
    setup.search("Premier compte").await;
    let sam = setup.app.client();
    sam.register("sam@example.com").await;
    sam.post("/api/job-searches", json!({ "query": "Second compte" }))
        .await
        .assert_status(StatusCode::CREATED);

    // Le propriétaire referme la recherche : les alertes suivent, sans rien effacer.
    let (closed, script) = state_with_offers(pool.clone(), &[("JOB_SEARCH_ACCESS", "off")], vec![]);
    let report = alerts::pass(&closed, tomorrow(), Duration::ZERO).await;
    assert_eq!(report.unwrap(), NOTHING);
    assert!(script.asked().is_empty());

    let (owner_only, script) = state_with_offers(pool, &[], vec![Some(Vec::new())]);
    let report = alerts::pass(&owner_only, tomorrow(), Duration::ZERO).await;
    assert_eq!(report.unwrap().searches, 1);
    assert_eq!(script.asked(), ["Premier compte"]);
    let list = sam.get("/api/job-searches").await.json();
    assert_eq!(list["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn alerts_wait_for_a_person_who_left(pool: PgPool) {
    let answers = vec![Some(Vec::new()), Some(vec![offer("1", "Acme")])];
    let setup = setup(pool, &[], answers).await;
    setup.search("Dev").await;
    sqlx::query("UPDATE users SET last_visit_at = now() - interval '32 days'")
        .execute(&setup.app.pool)
        .await
        .unwrap();
    assert_eq!(setup.pass(tomorrow()).await, NOTHING);

    // Elle revient : Hublot demande ses notifications, et les alertes reprennent.
    assert_eq!(setup.notifications().await["unread"], 0);
    assert_eq!(setup.pass(tomorrow()).await.notifications, 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn what_the_person_does_during_a_pass_wins(pool: PgPool) {
    let answers = vec![
        Some(vec![offer("1", "Acme")]),
        Some(vec![offer("2", "Boréal")]),
    ];
    let setup = setup(pool, &[], answers).await;
    let search = setup.search("Dev").await;
    let user_id = sqlx::query_scalar("SELECT id FROM users")
        .fetch_one(&setup.app.pool)
        .await
        .unwrap();
    let id = search["id"].as_str().unwrap().parse().unwrap();
    let before = repo::job_search::get(&setup.app.pool, user_id, id)
        .await
        .unwrap();
    let change = json!({ "query": "Autre métier" });
    setup.client.patch(&path(&search), change).await;

    // Le service répond à l'ancienne question une fois la nouvelle enregistrée.
    let late = hublot_core::job_search::Found {
        offers: vec![offer("3", "Cirrus")],
        ..Default::default()
    };
    let notified = repo::job_search::renew(
        &setup.app.pool,
        user_id,
        &before,
        &before.criteria,
        late,
        true,
        tomorrow(),
    )
    .await
    .unwrap();
    assert!(notified.is_none());
    let after = setup.client.get(&path(&search)).await.json();
    assert_eq!(after["criteria"]["query"], "Autre métier");
    assert_eq!(after["offers"][0]["company"], "Boréal");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_pass_forgets_what_is_two_months_old(pool: PgPool) {
    let answers = vec![Some(vec![offer("1", "Acme"), offer("2", "Boréal")])];
    let setup = setup(pool, &[], answers).await;
    let search = setup.search("Dev").await;
    let hidden = search["offers"][0]["id"].as_str().unwrap();
    setup
        .client
        .patch(
            &format!("/api/job-offers/{hidden}"),
            json!({ "hidden": true }),
        )
        .await;
    setup
        .client
        .delete(&path(&search))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let now = OffsetDateTime::now_utc();
    for (title, days) in [("Récente", 59), ("Ancienne", 61)] {
        sqlx::query(
            "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) \
             SELECT gen_random_uuid(), id, 'new_offers', $1, '', '/app/offers', $2 FROM users",
        )
        .bind(title)
        .bind(now - SignedDuration::days(days))
        .execute(&setup.app.pool)
        .await
        .unwrap();
    }
    let hidden_offers = async || -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM job_offers")
            .fetch_one(&setup.app.pool)
            .await
            .unwrap()
    };

    setup.pass(now).await;
    assert_eq!(read(&setup.notifications().await, "title"), ["Récente"]);
    assert_eq!(hidden_offers().await, 1, "it must not come back yet");
    setup.pass(now + SignedDuration::days(61)).await;
    assert!(read(&setup.notifications().await, "title").is_empty());
    assert_eq!(hidden_offers().await, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn notifications_belong_to_one_account(pool: PgPool) {
    let setup = setup(pool, &[], Vec::new()).await;
    let stranger = setup.app.client();
    for refused in [
        stranger.get("/api/notifications").await,
        stranger.post_empty("/api/notifications/read").await,
    ] {
        refused.assert_status(StatusCode::UNAUTHORIZED);
    }
    let sam = setup.app.client();
    sam.register("sam@example.com").await;
    sqlx::query(
        "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) \
         SELECT gen_random_uuid(), id, 'new_offers', 'N° ' || n, '', '/app/offers', \
           now() - make_interval(mins => n) \
         FROM users, generate_series(1, 32) n",
    )
    .execute(&setup.app.pool)
    .await
    .unwrap();

    let mine = setup.notifications().await;
    assert_eq!(mine["unread"], 32, "even those the list does not show");
    let titles = read(&mine, "title");
    assert_eq!(titles.len(), 30);
    assert_eq!(titles[..2], ["N° 1", "N° 2"], "the last one first");

    // Celles d'un autre compte ne bougent pas, même citées par leur identifiant.
    let ids = json!({ "ids": [mine["items"][0]["id"], mine["items"][1]["id"]] });
    for client in [&sam, &setup.client] {
        client
            .post("/api/notifications/read", ids.clone())
            .await
            .assert_status(StatusCode::NO_CONTENT);
    }
    assert_eq!(notifications(&sam).await["unread"], 32);
    assert_eq!(setup.notifications().await["unread"], 30);
    setup
        .client
        .post_empty("/api/notifications/read")
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(setup.notifications().await["unread"], 0);
    assert_eq!(notifications(&sam).await["unread"], 32);

    let refused = setup
        .client
        .post("/api/notifications/read", json!({ "ids": ["12"] }))
        .await;
    refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let export = setup.client.get("/api/account/export").await.json();
    assert_eq!(export["notifications"].as_array().unwrap().len(), 32);
}
