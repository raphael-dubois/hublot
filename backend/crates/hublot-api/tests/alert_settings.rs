//! Où recevoir ses alertes : l'accord donné par un code, les téléphones inscrits, et ce
//! qui n'est jamais accepté.

mod common;

use std::sync::Arc;

use axum::http::{Method, StatusCode};
use common::delivery::{Mailbox, Phone, PushDesk, state_with_delivery};
use common::{Client, TestApp, test_config};
use hublot_core::push::service::Delivery;
use serde_json::{Value, json};
use sqlx::PgPool;

struct Setup {
    app: TestApp,
    mailbox: Arc<Mailbox>,
    desk: Arc<PushDesk>,
    client: Client,
}

async fn setup(pool: PgPool) -> Setup {
    let (state, mailbox, desk) = state_with_delivery(pool.clone());
    let app = TestApp::from_state(state, pool);
    let client = app.client();
    client.register("alex@example.com").await;
    Setup {
        app,
        mailbox,
        desk,
        client,
    }
}

impl Setup {
    async fn settings(&self) -> Value {
        settings(&self.client).await
    }

    async fn switch_email(&self, enabled: bool) -> common::TestResponse {
        self.client
            .put("/api/alerts/email", json!({ "enabled": enabled }))
            .await
    }

    async fn confirm(&self, code: &str) -> common::TestResponse {
        self.client
            .post("/api/alerts/email/confirm", json!({ "code": code }))
            .await
    }

    /// Fait comme si le dernier code était parti il y a tant de minutes.
    async fn age_code(&self, minutes: i32) {
        sqlx::query(
            "UPDATE email_alerts SET code_sent_at = code_sent_at - $1 * interval '1 minute'",
        )
        .bind(minutes)
        .execute(&self.app.pool)
        .await
        .unwrap();
    }
}

async fn settings(client: &Client) -> Value {
    let response = client.get("/api/alerts").await;
    response.assert_status(StatusCode::OK);
    response.json()
}

async fn add_phone(client: &Client, phone: &Phone, label: &str) -> common::TestResponse {
    client
        .post("/api/alerts/devices", phone.subscription(label))
        .await
}

fn refused_field(response: &common::TestResponse) -> String {
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let details = response.json()["error"]["details"].clone();
    details.as_object().unwrap().keys().next().unwrap().clone()
}

/// Un chiffre de travers : jamais le bon code.
fn wrong(code: &str) -> String {
    let first = if code.starts_with('0') { '1' } else { '0' };
    format!("{first}{}", &code[1..])
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn everything_is_off_at_first(pool: PgPool) {
    let app = TestApp::new(pool.clone());
    let client = app.client();
    client.register("alex@example.com").await;
    let first = settings(&client).await;
    assert_eq!(
        first["email"],
        json!({ "available": false, "status": "off", "address": "alex@example.com" })
    );
    assert_eq!(first["push"]["devices"], json!([]));
    assert_eq!(first["push"]["public_key"].as_str().unwrap().len(), 87);

    // La clé du serveur ne change pas quand il redémarre : les téléphones y tiennent.
    let restarted = TestApp::new(pool);
    let other = restarted.client();
    other.register("sam@example.com").await;
    assert_eq!(
        settings(&other).await["push"]["public_key"],
        first["push"]["public_key"]
    );

    // Sans serveur de courrier, activer est refusé, couper est sans effet.
    let refused = client
        .put("/api/alerts/email", json!({ "enabled": true }))
        .await;
    refused.assert_status(StatusCode::CONFLICT);
    client
        .put("/api/alerts/email", json!({ "enabled": false }))
        .await
        .assert_status(StatusCode::OK);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_address_says_yes_by_copying_its_code(pool: PgPool) {
    let setup = setup(pool).await;
    let pending = setup.switch_email(true).await;
    pending.assert_status(StatusCode::OK);
    assert_eq!(pending.json()["email"]["status"], "pending");

    // Un double clic n'envoie qu'un code.
    setup.switch_email(true).await.assert_status(StatusCode::OK);
    let mails = setup.mailbox.take();
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].to, "alex@example.com");
    let code = mails[0].subject.rsplit(' ').next().unwrap();
    assert!(mails[0].text.contains(code));

    assert_eq!(refused_field(&setup.confirm(&wrong(code)).await), "code");
    assert_eq!(refused_field(&setup.confirm("12").await), "code");
    // Copié depuis l'e-mail avec ses espaces, il passe.
    let confirmed = setup
        .confirm(&format!(" {} {} ", &code[..3], &code[3..]))
        .await;
    confirmed.assert_status(StatusCode::OK);
    assert_eq!(confirmed.json()["email"]["status"], "on");
    // Il ne sert qu'une fois.
    assert_eq!(refused_field(&setup.confirm(code).await), "code");

    // L'adresse a dit oui : couper puis réactiver ne redemande rien.
    let off = setup.switch_email(false).await;
    assert_eq!(off.json()["email"]["status"], "off");
    let on = setup.switch_email(true).await;
    assert_eq!(on.json()["email"]["status"], "on");
    assert!(setup.mailbox.take().is_empty());

    // Une autre adresse n'a encore rien dit.
    sqlx::query("UPDATE users SET email = 'new@example.com'")
        .execute(&setup.app.pool)
        .await
        .unwrap();
    assert_eq!(setup.settings().await["email"]["status"], "off");
    let pending = setup.switch_email(true).await;
    assert_eq!(pending.json()["email"]["status"], "pending");
    assert_eq!(setup.mailbox.take()[0].to, "new@example.com");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_code_lasts_thirty_minutes_and_five_tries(pool: PgPool) {
    let setup = setup(pool).await;
    setup.switch_email(true).await;
    let code = setup.mailbox.take_code();
    setup.age_code(31).await;
    assert_eq!(refused_field(&setup.confirm(&code).await), "code");
    assert_eq!(setup.settings().await["email"]["status"], "off");

    setup.switch_email(true).await;
    let code = setup.mailbox.take_code();
    for _ in 0..5 {
        assert_eq!(refused_field(&setup.confirm(&wrong(&code)).await), "code");
    }
    assert_eq!(refused_field(&setup.confirm(&code).await), "code");
    assert_eq!(setup.settings().await["email"]["status"], "off");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn three_codes_leave_in_a_day_at_most(pool: PgPool) {
    let setup = setup(pool).await;
    // Un code qui ne part pas ne compte pas.
    setup.mailbox.set_down(true);
    for _ in 0..4 {
        let refused = setup.switch_email(true).await;
        refused.assert_status(StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(refused.error_code(), "MAIL_UNAVAILABLE");
    }
    assert_eq!(setup.settings().await["email"]["status"], "off");
    setup.mailbox.set_down(false);

    let mut codes = Vec::new();
    for _ in 0..3 {
        setup.switch_email(true).await.assert_status(StatusCode::OK);
        codes.push(setup.mailbox.take_code());
        setup.age_code(2).await;
    }
    let refused = setup.switch_email(true).await;
    refused.assert_status(StatusCode::CONFLICT);
    assert!(setup.mailbox.take().is_empty());

    // Seul le dernier code compte, et il marche toujours.
    if codes[0] != codes[2] {
        assert_eq!(refused_field(&setup.confirm(&codes[0]).await), "code");
    }
    setup.confirm(&codes[2]).await.assert_status(StatusCode::OK);

    // Le lendemain, le compte repart de zéro.
    sqlx::query("UPDATE email_alerts SET codes_on = codes_on - 1, confirmed_address = NULL")
        .execute(&setup.app.pool)
        .await
        .unwrap();
    setup.switch_email(true).await.assert_status(StatusCode::OK);
    setup.mailbox.take_code();
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_phone_receives_a_first_notification(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = Phone::new("a");
    let added = add_phone(&setup.client, &phone, "Chrome sur Android").await;
    added.assert_status(StatusCode::CREATED);
    let push = added.json()["push"].clone();
    assert_eq!(push["devices"].as_array().unwrap().len(), 1);
    assert_eq!(push["devices"][0]["label"], "Chrome sur Android");
    // Rien de plus ne sort du serveur.
    let mut fields: Vec<_> = push["devices"][0].as_object().unwrap().keys().collect();
    fields.sort();
    assert_eq!(fields, ["created_at", "id", "label"]);

    let envelopes = setup.desk.take();
    assert_eq!(envelopes.len(), 1);
    let public_key = push["public_key"].as_str().unwrap();
    assert!(envelopes[0].authorization.ends_with(public_key));
    assert_eq!(
        phone.read(&envelopes[0]),
        json!({
            "title": "Ce téléphone recevra vos alertes.",
            "body": "Vous pouvez les couper dans les paramètres de Hublot.",
            "link": "/app/settings?section=alerts",
        })
    );

    let id = push["devices"][0]["id"].as_str().unwrap();
    let path = format!("/api/alerts/devices/{id}");
    setup
        .client
        .delete(&path)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    assert_eq!(setup.settings().await["push"]["devices"], json!([]));
    setup
        .client
        .delete(&path)
        .await
        .assert_status(StatusCode::NOT_FOUND);
}

/// `ENCRYPTION_KEY` a changé : la clé qui signe est perdue, et les téléphones n'acceptaient
/// qu'elle.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_new_encryption_key_starts_over(pool: PgPool) {
    let setup = setup(pool.clone()).await;
    add_phone(&setup.client, &Phone::new("a"), "Chrome sur Android").await;
    let before = setup.settings().await["push"]["public_key"].clone();

    let key = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    let changed = TestApp::with_config(pool, test_config(&[("ENCRYPTION_KEY", key)]));
    let client = changed.client();
    client.register("sam@example.com").await;
    assert_ne!(settings(&client).await["push"]["public_key"], before);
    assert_eq!(setup.settings().await["push"]["devices"], json!([]));
    add_phone(&client, &Phone::new("a"), "Chrome sur Android")
        .await
        .assert_status(StatusCode::CREATED);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_phone_that_cannot_be_reached_is_not_kept(pool: PgPool) {
    let setup = setup(pool).await;
    for delivery in [
        Delivery::DeviceGone,
        Delivery::Failed("the service answered 503".to_owned()),
    ] {
        let phone = Phone::new("a");
        setup.desk.answer(&phone, delivery);
        let refused = add_phone(&setup.client, &phone, "Chrome sur Android").await;
        assert_eq!(refused_field(&refused), "endpoint");
        assert_eq!(setup.desk.take().len(), 1);
        assert_eq!(setup.settings().await["push"]["devices"], json!([]));
    }
}

/// Le serveur n'envoie rien ailleurs que chez les services des navigateurs.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn only_a_real_phone_can_register(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = Phone::new("a");
    let refuse = async |change: fn(&mut Value), field: &str| {
        let mut body = phone.subscription("Chrome sur Android");
        change(&mut body);
        let refused = setup.client.post("/api/alerts/devices", body).await;
        assert_eq!(refused_field(&refused), field);
    };
    refuse(
        |body| body["endpoint"] = "https://example.com/a".into(),
        "endpoint",
    )
    .await;
    refuse(
        |body| body["endpoint"] = "http://fcm.googleapis.com/fcm/send/a".into(),
        "endpoint",
    )
    .await;
    refuse(|body| body["keys"]["p256dh"] = "AAAA".into(), "keys").await;
    refuse(|body| body["label"] = " ".into(), "label").await;
    assert!(setup.desk.take().is_empty());

    for index in 0..10 {
        let phone = Phone::new(&format!("phone-{index}"));
        add_phone(&setup.client, &phone, "Chrome sur Android")
            .await
            .assert_status(StatusCode::CREATED);
    }
    assert_eq!(setup.desk.take().len(), 10);
    let one_more = add_phone(&setup.client, &phone, "Chrome sur Android").await;
    assert_eq!(refused_field(&one_more), "label");
    assert!(setup.desk.take().is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_phone_belongs_to_the_last_account_that_registered_it(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = Phone::new("a");
    add_phone(&setup.client, &phone, "Chrome sur Android").await;
    // Inscrit une seconde fois, il n'est là qu'une fois.
    let again = add_phone(&setup.client, &phone, "Mon téléphone").await;
    let devices = again.json()["push"]["devices"].clone();
    assert_eq!(devices.as_array().unwrap().len(), 1);
    assert_eq!(devices[0]["label"], "Mon téléphone");

    let other = setup.app.client();
    other.register("sam@example.com").await;
    let moved = add_phone(&other, &phone, "Le téléphone de Sam").await;
    assert_eq!(moved.json()["push"]["devices"].as_array().unwrap().len(), 1);
    assert_eq!(setup.settings().await["push"]["devices"], json!([]));

    // L'appareil d'un autre compte est introuvable.
    let id = moved.json()["push"]["devices"][0]["id"].clone();
    let path = format!("/api/alerts/devices/{}", id.as_str().unwrap());
    setup
        .client
        .delete(&path)
        .await
        .assert_status(StatusCode::NOT_FOUND);
    assert_eq!(
        settings(&other).await["push"]["devices"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_export_names_the_phones_and_the_account_takes_them_away(pool: PgPool) {
    let setup = setup(pool).await;
    let phone = Phone::new("secret-address");
    add_phone(&setup.client, &phone, "Chrome sur Android").await;
    setup.switch_email(true).await;
    let code = setup.mailbox.take_code();
    setup.confirm(&code).await.assert_status(StatusCode::OK);

    let export = setup.client.get("/api/account/export").await;
    let text = String::from_utf8(export.body.to_vec()).unwrap();
    assert_eq!(export.json()["alert_settings"]["email"], "on");
    assert_eq!(
        export.json()["alert_settings"]["devices"][0]["label"],
        "Chrome sur Android"
    );
    assert!(!text.contains("secret-address"));
    let keys = phone.subscription("")["keys"].clone();
    assert!(!text.contains(keys["auth"].as_str().unwrap()));

    let deletion = json!({ "confirm": "SUPPRIMER" });
    setup
        .client
        .request(Method::DELETE, "/api/account", Some(deletion))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM push_devices) + (SELECT count(*) FROM email_alerts)",
    )
    .fetch_one(&setup.app.pool)
    .await
    .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_session_is_needed(pool: PgPool) {
    let app = TestApp::new(pool);
    let stranger = app.client();
    let phone = Phone::new("a");
    let id = uuid::Uuid::new_v4();
    for response in [
        stranger.get("/api/alerts").await,
        stranger
            .put("/api/alerts/email", json!({ "enabled": true }))
            .await,
        stranger
            .post("/api/alerts/email/confirm", json!({ "code": "123456" }))
            .await,
        add_phone(&stranger, &phone, "Chrome sur Android").await,
        stranger.delete(&format!("/api/alerts/devices/{id}")).await,
    ] {
        response.assert_status(StatusCode::UNAUTHORIZED);
    }
}
