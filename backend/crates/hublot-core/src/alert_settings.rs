//! Recevoir ses alertes ailleurs que dans Hublot (contrat, section 4.17) : ce que la
//! personne choisit, et la preuve qu'elle le veut.
//!
//! - **E-mail** : l'adresse d'un compte n'est pas vérifiée à l'inscription. Un code y
//!   part d'abord, et rien d'autre tant qu'il n'est pas recopié dans Hublot.
//! - **Téléphone** : l'appareil s'inscrit lui-même, et reçoit aussitôt une première
//!   notification. Si elle n'arrive pas chez lui, il n'est pas gardé.
//!
//! L'envoi des alertes, lui, est fait par le facteur (`hublot-api/src/postman.rs`).

use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::crypto::SecretBox;
use crate::domain::alert_settings::{
    ALERT_SETTINGS_LINK, AlertSettings, EmailAlerts, NewDevice, PushAlerts,
};
use crate::domain::user::User;
use crate::error::{CoreError, CoreResult};
use crate::mail::{Mailer, letters};
use crate::messages::{error, field, notification};
use crate::push::service::Delivery;
use crate::push::{Message, Pusher};
use crate::repo;

/// Réglages de la personne. `available` : ce serveur sait envoyer des e-mails.
pub async fn get(
    pool: &PgPool,
    pusher: &Pusher,
    available: bool,
    user: &User,
    now: OffsetDateTime,
) -> CoreResult<AlertSettings> {
    Ok(AlertSettings {
        email: EmailAlerts {
            available,
            status: repo::email_alerts::status(pool, user.id, now).await?,
            address: user.email.clone(),
        },
        push: PushAlerts {
            public_key: pusher.key(pool).await?.public(),
            devices: repo::push::list(pool, user.id).await?,
        },
    })
}

/// Active ou coupe les e-mails. La première fois, l'activation attend le code qui part
/// à l'adresse du compte.
pub async fn switch_email(
    pool: &PgPool,
    mailer: Option<&dyn Mailer>,
    secrets: &SecretBox,
    user: &User,
    enabled: bool,
    now: OffsetDateTime,
) -> CoreResult<()> {
    if !enabled {
        return repo::email_alerts::disable(pool, user.id).await;
    }
    let mailer = mailer.ok_or(CoreError::Conflict(error::NO_MAIL_SERVER))?;
    if repo::email_alerts::enable_if_confirmed(pool, user.id, now).await?
        || repo::email_alerts::code_just_sent(pool, user.id, now).await?
    {
        return Ok(());
    }

    let code = format!("{:06}", rand::random_range(0..1_000_000));
    let hash = secrets.fingerprint(&code_use(user), &code);
    if !repo::email_alerts::keep_code(pool, user.id, &hash, now).await? {
        return Err(CoreError::Conflict(error::TOO_MANY_CODES));
    }
    if let Err(err) = mailer.send(&letters::code(&user.email, &code)).await {
        repo::email_alerts::drop_code(pool, user.id, &hash).await?;
        return Err(CoreError::MailUnavailable(err.to_string()));
    }
    Ok(())
}

/// Vérifie le code recopié par la personne. S'il est bon, les e-mails sont actifs.
pub async fn confirm_email(
    pool: &PgPool,
    secrets: &SecretBox,
    user: &User,
    code: &str,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let expected = repo::email_alerts::try_code(pool, user.id, now)
        .await?
        .ok_or_else(|| CoreError::field("code", field::CODE_EXPIRED))?;
    if secrets.fingerprint(&code_use(user), code) != expected {
        return Err(CoreError::field("code", field::CODE_WRONG));
    }
    repo::email_alerts::confirm(pool, user.id, &user.email, now).await
}

/// Un code ne vaut que pour ce compte et cette adresse.
fn code_use(user: &User) -> String {
    format!("email-code/{}/{}", user.id, user.email)
}

/// Inscrit un appareil, s'il reçoit bien sa première notification.
pub async fn add_device(
    pool: &PgPool,
    pusher: &Pusher,
    user_id: Uuid,
    device: &NewDevice,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let id = repo::push::add(pool, user_id, device, now).await?;
    let first = Message {
        title: notification::FIRST_PUSH_TITLE.to_owned(),
        body: notification::FIRST_PUSH_BODY.to_owned(),
        link: ALERT_SETTINGS_LINK.to_owned(),
    };
    match pusher.send(pool, &device.address, &first, now).await? {
        Delivery::Accepted => Ok(()),
        refused => {
            tracing::warn!(?refused, "a new device cannot be reached");
            repo::push::forget(pool, id).await?;
            Err(CoreError::field("endpoint", field::DEVICE_UNREACHABLE))
        }
    }
}
