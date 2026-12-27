//! Le facteur : ce qui part sur un téléphone ou par e-mail, quand, et ce qui se passe
//! quand un envoi rate. Chaque test choisit l'heure du passage.

mod common;

use std::sync::Arc;

use axum::http::StatusCode;
use common::delivery::{Mailbox, Phone, PushDesk, state_with_delivery};
use common::{Client, TestApp};
use hublot_api::AppState;
use hublot_api::postman::{self, Report};
use hublot_core::domain::NotificationKind;
use hublot_core::domain::notification::NewNotification;
use hublot_core::push::service::Delivery;
use hublot_core::repo;
use serde_json::{Value, json};
use sqlx::PgPool;
use time::format_description::well_known::Rfc3339;
use time::{OffsetDateTime, SignedDuration, Time};
use uuid::Uuid;

const NOTHING: Report = Report {
    pushes: 0,
    mails: 0,
};

struct Setup {
    app: TestApp,
    state: AppState,
    mailbox: Arc<Mailbox>,
    desk: Arc<PushDesk>,
    alex: Person,
}

/// Une personne et son navigateur.
struct Person {
    id: Uuid,
    client: Client,
}

async fn setup(pool: PgPool) -> Setup {
    let (state, mailbox, desk) = state_with_delivery(pool.clone());
    let app = TestApp::from_state(state.clone(), pool);
    let alex = person(&app, "alex@example.com").await;
    Setup {
        app,
        state,
        mailbox,
        desk,
        alex,
    }
}

async fn person(app: &TestApp, email: &str) -> Person {
    let client = app.client();
    let user = client.register(email).await;
    let id = user["id"].as_str().unwrap().parse().unwrap();
    Person { id, client }
}

/// Une heure du 5 au 9 janvier 2026, à Paris (une heure de plus qu'en temps universel).
fn paris(day: u32, hour: u32, minute: u32) -> OffsetDateTime {
    let time = format!("2026-01-{day:02}T{hour:02}:{minute:02}:00+01:00");
    OffsetDateTime::parse(&time, &Rfc3339).unwrap()
}

impl Setup {
    async fn pass(&self, now: OffsetDateTime) -> Report {
        postman::pass(&self.state, now).await.unwrap()
    }

    /// Inscrit un téléphone, comme s'il l'était depuis longtemps.
    async fn add_phone(&self, person: &Person, name: &str) -> Phone {
        let phone = Phone::new(name);
        person
            .client
            .post("/api/alerts/devices", phone.subscription(name))
            .await
            .assert_status(StatusCode::CREATED);
        self.execute("UPDATE push_devices SET created_at = '2026-01-01'")
            .await;
        self.desk.take();
        phone
    }

    /// Active les e-mails, comme s'ils l'étaient depuis longtemps.
    async fn enable_email(&self, person: &Person) {
        let on = json!({ "enabled": true });
        person.client.put("/api/alerts/email", on).await;
        let code = json!({ "code": self.mailbox.take_code() });
        person
            .client
            .post("/api/alerts/email/confirm", code)
            .await
            .assert_status(StatusCode::OK);
        self.execute(
            "UPDATE email_alerts SET enabled_at = '2026-01-01' WHERE enabled_at IS NOT NULL",
        )
        .await;
    }

    /// Écrit une nouvelle, comme le fait la recherche de fond.
    async fn write(&self, person: &Person, search: &str, count: i32, at: OffsetDateTime) {
        let new = NewNotification {
            kind: NotificationKind::NewOffers,
            title: format!("{count} nouvelles offres pour « {search} »"),
            body: "Comptable général chez Acme.".to_owned(),
            link: format!("/app/offers?search={search}"),
            count,
        };
        let mut connection = self.app.pool.acquire().await.unwrap();
        repo::notifications::write(&mut connection, person.id, &new, at)
            .await
            .unwrap();
    }

    async fn execute(&self, sql: &'static str) {
        sqlx::query(sql).execute(&self.app.pool).await.unwrap();
    }

    /// Objets des e-mails partis depuis la dernière fois.
    fn subjects(&self) -> Vec<String> {
        let mails = self.mailbox.take();
        mails.into_iter().map(|mail| mail.subject).collect()
    }
}

async fn read_everything(person: &Person) {
    person
        .client
        .post("/api/notifications/read", json!({}))
        .await
        .assert_status(StatusCode::NO_CONTENT);
}

async fn devices(person: &Person) -> Value {
    person.client.get("/api/alerts").await.json()["push"]["devices"].clone()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn nothing_leaves_when_nothing_is_new(pool: PgPool) {
    let setup = setup(pool).await;
    setup.add_phone(&setup.alex, "a").await;
    setup.enable_email(&setup.alex).await;
    assert_eq!(setup.pass(paris(5, 9, 0)).await, NOTHING);

    setup.write(&setup.alex, "Paie", 2, paris(5, 9, 1)).await;
    read_everything(&setup.alex).await;
    assert_eq!(setup.pass(paris(5, 9, 2)).await, NOTHING);
    assert!(setup.desk.take().is_empty() && setup.mailbox.take().is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn nothing_leaves_when_nothing_was_asked(pool: PgPool) {
    let setup = setup(pool).await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    assert_eq!(setup.pass(paris(5, 9, 0)).await, NOTHING);

    // Le code est parti, mais personne ne l'a recopié.
    let on = json!({ "enabled": true });
    setup.alex.client.put("/api/alerts/email", on).await;
    setup.mailbox.take_code();
    assert_eq!(setup.pass(paris(6, 9, 0)).await, NOTHING);
    assert!(setup.mailbox.take().is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_phone_is_told_once_in_the_minute(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = setup.add_phone(&setup.alex, "a").await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;

    let report = setup.pass(paris(5, 7, 11)).await;
    assert_eq!(
        report,
        Report {
            pushes: 1,
            mails: 0
        }
    );
    let envelopes = setup.desk.take();
    assert_eq!(
        phone.read(&envelopes[0]),
        json!({
            "title": "2 nouvelles offres pour « Paie »",
            "body": "Comptable général chez Acme.",
            "link": "/app/offers?search=Paie",
        })
    );
    assert_eq!(setup.pass(paris(5, 7, 12)).await, NOTHING);

    // Une nouvelle plus fraîche sur la même recherche repart.
    setup.write(&setup.alex, "Paie", 3, paris(5, 19, 10)).await;
    assert_eq!(setup.pass(paris(5, 19, 11)).await.pushes, 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_old_story_does_not_ring(pool: PgPool) {
    let setup = setup(pool).await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    // Déjà là quand le téléphone s'inscrit.
    setup.add_phone(&setup.alex, "a").await;
    setup
        .execute("UPDATE push_devices SET created_at = '2026-01-05 08:00+01'")
        .await;
    assert_eq!(setup.pass(paris(5, 8, 1)).await, NOTHING);

    // Le serveur est resté arrêté plus d'un jour.
    setup.write(&setup.alex, "Audit", 2, paris(5, 9, 0)).await;
    assert_eq!(setup.pass(paris(6, 9, 1)).await, NOTHING);
    assert!(setup.desk.take().is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_lost_phone_is_forgotten(pool: PgPool) {
    let setup = setup(pool).await;
    let lost = setup.add_phone(&setup.alex, "lost").await;
    setup.add_phone(&setup.alex, "kept").await;
    setup.desk.answer(&lost, Delivery::DeviceGone);
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;

    assert_eq!(setup.pass(paris(5, 7, 11)).await.pushes, 1);
    assert_eq!(setup.desk.take().len(), 2);
    let devices = devices(&setup.alex).await;
    assert_eq!(devices.as_array().unwrap().len(), 1);
    assert_eq!(devices[0]["label"], "kept");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_outage_delays_the_phone_without_insisting(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = setup.add_phone(&setup.alex, "a").await;
    let outage = Delivery::Failed("the service answered 503".to_owned());
    setup.desk.answer(&phone, outage);
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    setup.write(&setup.alex, "Audit", 1, paris(5, 7, 10)).await;

    // Un essai suffit pour voir que le service ne répond pas.
    assert_eq!(setup.pass(paris(5, 7, 11)).await, NOTHING);
    assert_eq!(setup.desk.take().len(), 1);
    // Deux minutes de pause, puis quatre.
    assert_eq!(setup.pass(paris(5, 7, 12)).await, NOTHING);
    assert!(setup.desk.take().is_empty());
    assert_eq!(setup.pass(paris(5, 7, 13)).await, NOTHING);
    assert_eq!(setup.desk.take().len(), 1);
    assert_eq!(setup.pass(paris(5, 7, 16)).await, NOTHING);
    assert!(setup.desk.take().is_empty());

    setup.desk.answer(&phone, Delivery::Accepted);
    assert_eq!(setup.pass(paris(5, 7, 17)).await.pushes, 2);
    assert_eq!(setup.pass(paris(5, 7, 18)).await, NOTHING);
    assert_eq!(setup.desk.take().len(), 2);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn one_phone_reached_is_enough(pool: PgPool) {
    let setup = setup(pool).await;
    let broken = setup.add_phone(&setup.alex, "broken").await;
    setup.add_phone(&setup.alex, "fine").await;
    let outage = Delivery::Failed("the service answered 500".to_owned());
    setup.desk.answer(&broken, outage);
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;

    assert_eq!(setup.pass(paris(5, 7, 11)).await.pushes, 1);
    // Celui qui a reçu n'est pas dérangé une seconde fois à cause de l'autre.
    setup.desk.take();
    assert_eq!(setup.pass(paris(5, 7, 14)).await, NOTHING);
    assert!(setup.desk.take().is_empty());
}

/// Le seul téléphone prêt n'existe plus : la nouvelle attend celui qui est en pause.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_phone_in_pause_keeps_its_turn(pool: PgPool) {
    let setup = setup(pool).await;
    let paused = setup.add_phone(&setup.alex, "paused").await;
    let lost = setup.add_phone(&setup.alex, "lost").await;
    let outage = Delivery::Failed("the service answered 500".to_owned());
    setup.desk.answer(&paused, outage);
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    assert_eq!(setup.pass(paris(5, 7, 11)).await.pushes, 1);

    setup.desk.answer(&paused, Delivery::Accepted);
    setup.desk.answer(&lost, Delivery::DeviceGone);
    setup.write(&setup.alex, "Audit", 1, paris(5, 7, 11)).await;
    assert_eq!(setup.pass(paris(5, 7, 12)).await, NOTHING);
    assert_eq!(setup.pass(paris(5, 7, 13)).await.pushes, 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn one_mail_leaves_in_the_morning(pool: PgPool) {
    let setup = setup(pool).await;
    setup.enable_email(&setup.alex).await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 19, 10)).await;
    setup.write(&setup.alex, "Audit", 3, paris(6, 7, 10)).await;

    assert_eq!(setup.pass(paris(5, 19, 11)).await, NOTHING);
    assert_eq!(setup.pass(paris(6, 7, 59)).await, NOTHING);
    let report = setup.pass(paris(6, 8, 0)).await;
    assert_eq!(
        report,
        Report {
            pushes: 0,
            mails: 1
        }
    );
    let mails = setup.mailbox.take();
    assert_eq!(mails[0].to, "alex@example.com");
    assert_eq!(mails[0].subject, "5 nouvelles offres pour vos recherches");
    assert!(
        mails[0]
            .text
            .contains("https://hublot.example/app/offers?search=Paie")
    );
    assert!(
        mails[0]
            .text
            .contains("https://hublot.example/app/offers?search=Audit")
    );

    // Le même jour, plus rien ne part : la suite attend le lendemain.
    setup
        .write(&setup.alex, "Fiscalité", 4, paris(6, 9, 0))
        .await;
    assert_eq!(setup.pass(paris(6, 9, 1)).await, NOTHING);
    assert_eq!(setup.pass(paris(7, 8, 0)).await.mails, 1);
    assert_eq!(setup.subjects(), ["4 nouvelles offres pour « Fiscalité »"]);
    assert_eq!(setup.pass(paris(8, 8, 0)).await, NOTHING);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_mail_waits_for_the_next_morning_after_noon(pool: PgPool) {
    let setup = setup(pool).await;
    setup.enable_email(&setup.alex).await;
    // Le serveur était arrêté le matin.
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    assert_eq!(setup.pass(paris(5, 12, 0)).await, NOTHING);
    assert_eq!(setup.pass(paris(6, 8, 0)).await.mails, 1);

    // Une nouvelle de la matinée part tout de suite si aucun message n'est parti.
    setup.write(&setup.alex, "Audit", 2, paris(7, 10, 30)).await;
    assert_eq!(setup.pass(paris(7, 10, 31)).await.mails, 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_mail_outage_loses_nothing_and_repeats_nothing(pool: PgPool) {
    let setup = setup(pool).await;
    setup.enable_email(&setup.alex).await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;
    setup.mailbox.set_down(true);
    assert_eq!(setup.pass(paris(5, 8, 0)).await, NOTHING);
    setup.mailbox.set_down(false);
    // Deux minutes de pause avant de réessayer.
    assert_eq!(setup.pass(paris(5, 8, 1)).await, NOTHING);
    assert_eq!(setup.pass(paris(5, 8, 2)).await.mails, 1);
    assert_eq!(setup.pass(paris(5, 8, 3)).await, NOTHING);
    assert_eq!(setup.subjects(), ["2 nouvelles offres pour « Paie »"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_a_willing_address_receives_the_mail(pool: PgPool) {
    let setup = setup(pool).await;
    setup.enable_email(&setup.alex).await;
    setup.write(&setup.alex, "Paie", 2, paris(5, 7, 10)).await;

    // L'adresse du compte a changé : la nouvelle n'a rien accepté.
    setup
        .execute("UPDATE users SET email = 'new@example.com'")
        .await;
    assert_eq!(setup.pass(paris(5, 8, 0)).await, NOTHING);
    setup
        .execute("UPDATE users SET email = 'alex@example.com'")
        .await;

    let off = json!({ "enabled": false });
    setup.alex.client.put("/api/alerts/email", off).await;
    assert_eq!(setup.pass(paris(5, 8, 1)).await, NOTHING);

    // Réactivés, les e-mails ne ressortent pas ce qui date d'avant.
    let on = json!({ "enabled": true });
    setup.alex.client.put("/api/alerts/email", on).await;
    assert_eq!(setup.pass(paris(5, 8, 2)).await, NOTHING);
    assert!(setup.mailbox.take().is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn each_person_receives_only_her_own_news(pool: PgPool) {
    let setup = setup(pool).await;
    let sam = person(&setup.app, "sam@example.com").await;
    setup.add_phone(&setup.alex, "alex").await;
    let phone = setup.add_phone(&sam, "sam").await;
    setup.enable_email(&setup.alex).await;
    setup.enable_email(&sam).await;
    setup.write(&sam, "Paie", 2, paris(5, 8, 10)).await;

    let report = setup.pass(paris(5, 8, 11)).await;
    assert_eq!(
        report,
        Report {
            pushes: 1,
            mails: 1
        }
    );
    let envelopes = setup.desk.take();
    assert_eq!(phone.read(&envelopes[0])["link"], "/app/offers?search=Paie");
    assert_eq!(setup.mailbox.take()[0].to, "sam@example.com");

    // Le compte supprimé emporte tout : plus rien ne part.
    setup.write(&sam, "Audit", 2, paris(6, 7, 10)).await;
    repo::users::delete(&setup.app.pool, sam.id).await.unwrap();
    assert_eq!(setup.pass(paris(6, 8, 0)).await, NOTHING);
}

/// De la recherche de fond jusqu'au téléphone et à l'e-mail.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn new_offers_reach_the_person_outside_hublot(pool: PgPool) {
    use common::offers::{offer, state_with_offers};
    use hublot_api::alerts;

    let answers = vec![
        Some(vec![offer("1", "Acme")]),
        Some(vec![offer("1", "Acme"), offer("2", "Nova")]),
    ];
    let (_, script) = state_with_offers(pool.clone(), &[], answers);
    let (state, mailbox, desk) = state_with_delivery(pool.clone());
    let state = state.with_offer_source(script);
    let app = TestApp::from_state(state.clone(), pool);
    let alex = person(&app, "alex@example.com").await;
    let setup = Setup {
        app,
        state,
        mailbox,
        desk,
        alex,
    };
    let phone = setup.add_phone(&setup.alex, "a").await;
    setup.enable_email(&setup.alex).await;
    let search = json!({ "query": "Comptable" });
    let created = setup.alex.client.post("/api/job-searches", search).await;
    created.assert_status(StatusCode::CREATED);
    let id = created.json()["id"].as_str().unwrap().to_owned();

    // Demain à 7 h 10 : la recherche a plus de douze heures.
    let now = OffsetDateTime::now_utc();
    let morning = (now + SignedDuration::days(1))
        .date()
        .with_time(Time::from_hms(6, 10, 0).unwrap())
        .assume_utc();
    let morning =
        morning + SignedDuration::days(i64::from(morning - now < SignedDuration::hours(12)));
    let found = alerts::pass(&setup.state, morning, std::time::Duration::ZERO)
        .await
        .unwrap();
    assert_eq!(found.notifications, 1);
    assert_eq!(
        setup
            .pass(morning + SignedDuration::minutes(1))
            .await
            .pushes,
        1
    );
    let message = phone.read(&setup.desk.take()[0]);
    assert_eq!(message["link"], format!("/app/offers?search={id}"));
    // 9 h 10 ou 10 h 10 à Paris, selon la saison.
    assert_eq!(
        setup.pass(morning + SignedDuration::hours(2)).await.mails,
        1
    );
    assert_eq!(setup.subjects(), [message["title"].as_str().unwrap()]);
}
