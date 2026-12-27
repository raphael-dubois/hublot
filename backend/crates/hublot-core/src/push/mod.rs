//! Notifications sur le téléphone (Web Push), même quand Hublot est fermé.
//!
//! Le navigateur du téléphone donne à Hublot une adresse chez son service de
//! notifications (Google, Mozilla, Apple ou Microsoft) et de quoi chiffrer. Envoyer,
//! c'est donc : chiffrer le message pour l'appareil ([`encryption`]), le signer
//! ([`server_key`]), puis le confier à ce service ([`service`]).

pub mod encryption;
pub mod server_key;
pub mod service;

use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;
use tokio::sync::OnceCell;

use crate::crypto::SecretBox;
use crate::error::{CoreError, CoreResult};
use crate::repo;
use server_key::ServerKey;
use service::{Delivery, Envelope, PushService};

/// Rattache la clé chiffrée à son usage : recopiée ailleurs, elle ne s'ouvre pas.
const KEY_USE: &[u8] = b"hublot/push-key/v1";

/// Où écrire à un appareil, et avec quoi chiffrer : ce que donne son navigateur.
#[derive(Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct Address {
    pub endpoint: String,
    pub public_key: Vec<u8>,
    pub auth: Vec<u8>,
}

/// Ce que l'appareil affiche. `frontend/public/sw.js` lit ces trois champs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Message {
    pub title: String,
    pub body: String,
    /// Page à ouvrir au toucher.
    pub link: String,
}

/// De quoi écrire aux appareils : le service et la clé de ce serveur.
pub struct Pusher {
    service: Arc<dyn PushService>,
    secrets: SecretBox,
    /// Adresse web de ce Hublot, montrée au service avec la signature.
    contact: Option<String>,
    /// Lue une seule fois : elle ne change plus.
    key: OnceCell<ServerKey>,
}

impl Pusher {
    /// `site` est l'adresse de Hublot. Les services n'acceptent comme contact qu'une
    /// adresse en `https` : en développement, il n'y en a pas.
    pub fn new(service: Arc<dyn PushService>, secrets: SecretBox, site: &str) -> Self {
        Self {
            service,
            secrets,
            contact: site.starts_with("https://").then(|| site.to_owned()),
            key: OnceCell::new(),
        }
    }

    /// Clé du serveur, créée la première fois que quelqu'un en a besoin.
    pub async fn key(&self, pool: &PgPool) -> CoreResult<&ServerKey> {
        self.key
            .get_or_try_init(|| async {
                if let Some(sealed) = repo::push::sealed_key(pool).await? {
                    if let Ok(document) = self.secrets.open(&sealed, KEY_USE) {
                        return ServerKey::read(&document);
                    }
                    // `ENCRYPTION_KEY` a changé. Les appareils inscrits n'acceptent que
                    // l'ancienne clé, qui est perdue : ils devront se réinscrire.
                    tracing::warn!("the push key is unreadable, registered devices are forgotten");
                    repo::push::forget_key(pool).await?;
                }
                let sealed = self.secrets.seal(&ServerKey::create()?, KEY_USE)?;
                let kept = repo::push::keep_key(pool, &sealed).await?;
                ServerKey::read(&self.secrets.open(&kept, KEY_USE)?)
            })
            .await
    }

    /// Envoie un message à un appareil.
    pub async fn send(
        &self,
        pool: &PgPool,
        to: &Address,
        message: &Message,
        now: DateTime<Utc>,
    ) -> CoreResult<Delivery> {
        let text = serde_json::to_vec(message)
            .map_err(|err| CoreError::Internal(format!("push message: {err}")))?;
        let key = self.key(pool).await?;
        let envelope = service::origin(&to.endpoint).and_then(|origin| {
            Some(Envelope {
                endpoint: to.endpoint.clone(),
                authorization: key
                    .authorization(&origin, self.contact.as_deref(), now)
                    .ok()?,
                body: encryption::encrypt(&text, &to.public_key, &to.auth).ok()?,
            })
        });
        Ok(match envelope {
            Some(envelope) => self.service.post(envelope).await,
            None => Delivery::Failed("the address or the keys of the device are wrong".to_owned()),
        })
    }
}
