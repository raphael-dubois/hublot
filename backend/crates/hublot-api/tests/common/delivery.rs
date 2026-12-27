//! De quoi suivre une alerte jusqu'à la personne, sans rien envoyer : un serveur de
//! courrier et un service de notifications qui gardent ce qu'on leur confie, et un
//! téléphone qui déchiffre comme un vrai.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use hublot_api::AppState;
use hublot_core::mail::{Mail, MailError, Mailer};
use hublot_core::push::service::{Delivery, Envelope, PushService};
use ring::aead::{AES_128_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use ring::agreement::{ECDH_P256, EphemeralPrivateKey, UnparsedPublicKey, agree_ephemeral};
use ring::hkdf::{HKDF_SHA256, KeyType, Salt};
use ring::rand::SystemRandom;
use serde_json::{Value, json};
use sqlx::PgPool;

use super::test_config;

/// Serveur de courrier de test.
#[derive(Default)]
pub struct Mailbox {
    down: AtomicBool,
    sent: Mutex<Vec<Mail>>,
}

impl Mailbox {
    /// Met le serveur en panne, ou le répare.
    pub fn set_down(&self, down: bool) {
        self.down.store(down, Ordering::SeqCst);
    }

    /// Messages arrivés depuis le dernier appel.
    pub fn take(&self) -> Vec<Mail> {
        std::mem::take(&mut self.sent.lock().unwrap())
    }

    /// Code du seul message arrivé.
    pub fn take_code(&self) -> String {
        let mails = self.take();
        assert_eq!(mails.len(), 1, "{mails:?}");
        mails[0].subject.rsplit(' ').next().unwrap().to_owned()
    }
}

#[async_trait]
impl Mailer for Mailbox {
    async fn send(&self, mail: &Mail) -> Result<(), MailError> {
        if self.down.load(Ordering::SeqCst) {
            return Err(MailError("the mail server is unreachable".to_owned()));
        }
        self.sent.lock().unwrap().push(mail.clone());
        Ok(())
    }
}

/// Service de notifications de test. Il accepte tout, sauf réponse contraire pour un
/// appareil.
#[derive(Default)]
pub struct PushDesk {
    answers: Mutex<HashMap<String, Delivery>>,
    received: Mutex<Vec<Envelope>>,
}

impl PushDesk {
    /// Réponse du service pour cet appareil, à partir de maintenant.
    pub fn answer(&self, phone: &Phone, delivery: Delivery) {
        let mut answers = self.answers.lock().unwrap();
        answers.insert(phone.endpoint.clone(), delivery);
    }

    /// Messages confiés depuis le dernier appel, même ceux qu'il a refusés.
    pub fn take(&self) -> Vec<Envelope> {
        std::mem::take(&mut self.received.lock().unwrap())
    }
}

#[async_trait]
impl PushService for PushDesk {
    async fn post(&self, envelope: Envelope) -> Delivery {
        let answers = self.answers.lock().unwrap();
        let answer = answers.get(&envelope.endpoint).cloned();
        self.received.lock().unwrap().push(envelope);
        answer.unwrap_or(Delivery::Accepted)
    }
}

/// Téléphone de test : son adresse chez le service, et les clés de son navigateur.
pub struct Phone {
    pub endpoint: String,
    key: EphemeralPrivateKey,
    auth: [u8; 16],
}

impl Phone {
    pub fn new(name: &str) -> Self {
        Self {
            endpoint: format!("https://fcm.googleapis.com/fcm/send/{name}"),
            key: EphemeralPrivateKey::generate(&ECDH_P256, &SystemRandom::new()).unwrap(),
            auth: rand::random(),
        }
    }

    /// Corps de `POST /api/alerts/devices`.
    pub fn subscription(&self, label: &str) -> Value {
        let public_key = self.key.compute_public_key().unwrap();
        json!({
            "endpoint": self.endpoint,
            "keys": {
                "p256dh": BASE64.encode(public_key.as_ref()),
                "auth": BASE64.encode(self.auth),
            },
            "label": label,
        })
    }

    /// Déchiffre un message comme le fait un navigateur (RFC 8291), et rend son contenu.
    pub fn read(self, envelope: &Envelope) -> Value {
        assert_eq!(envelope.endpoint, self.endpoint);
        let own_public_key = self.key.compute_public_key().unwrap();
        let (salt, rest) = envelope.body.split_at(16);
        let (sender_public_key, content) = rest[5..].split_at(usize::from(rest[4]));
        let sender = UnparsedPublicKey::new(&ECDH_P256, sender_public_key);
        let input = agree_ephemeral(self.key, &sender, |shared| {
            let info = [
                b"WebPush: info\0",
                own_public_key.as_ref(),
                sender_public_key,
            ];
            hkdf::<32>(&self.auth, shared, &info)
        })
        .unwrap();
        let key = hkdf::<16>(salt, &input, &[b"Content-Encoding: aes128gcm\0"]);
        let nonce = hkdf::<12>(salt, &input, &[b"Content-Encoding: nonce\0"]);

        let key = LessSafeKey::new(UnboundKey::new(&AES_128_GCM, &key).unwrap());
        let mut content = content.to_vec();
        let text = key
            .open_in_place(
                Nonce::assume_unique_for_key(nonce),
                Aad::empty(),
                &mut content,
            )
            .unwrap();
        // L'octet 2 termine le dernier morceau.
        serde_json::from_slice(text.strip_suffix(&[2]).unwrap()).unwrap()
    }
}

/// HKDF-SHA-256 (RFC 5869), avec la fonction de `ring` : une autre écriture que celle
/// du serveur, pour que l'une vérifie l'autre.
fn hkdf<const N: usize>(salt: &[u8], input: &[u8], info: &[&[u8]]) -> [u8; N] {
    struct Length(usize);
    impl KeyType for Length {
        fn len(&self) -> usize {
            self.0
        }
    }
    let mut output = [0; N];
    Salt::new(HKDF_SHA256, salt)
        .extract(input)
        .expand(info, Length(N))
        .unwrap()
        .fill(&mut output)
        .unwrap();
    output
}

/// État d'un serveur qui envoie tout à `Mailbox` et à `PushDesk`.
pub fn state_with_delivery(pool: PgPool) -> (AppState, Arc<Mailbox>, Arc<PushDesk>) {
    let config = test_config(&[("FRONTEND_URL", "https://hublot.example")]);
    let (mailbox, desk) = (Arc::new(Mailbox::default()), Arc::new(PushDesk::default()));
    let state = AppState::new(pool, config)
        .with_mailer(mailbox.clone())
        .with_push_service(desk.clone());
    (state, mailbox, desk)
}
