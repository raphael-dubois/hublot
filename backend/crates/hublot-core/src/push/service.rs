//! Les services de notifications des navigateurs, et l'envoi d'un message chiffré.

use std::time::Duration;

use async_trait::async_trait;
use reqwest::header::{AUTHORIZATION, CONTENT_ENCODING};
use reqwest::{StatusCode, Url, redirect};

/// Durée d'un envoi, connexion comprise.
const TIMEOUT: Duration = Duration::from_secs(10);
/// Un téléphone éteint reçoit le message s'il se rallume dans la journée, en secondes.
const TIME_TO_LIVE: u32 = 24 * 60 * 60;

/// Message chiffré et signé, prêt à partir.
#[derive(Debug, Clone)]
pub struct Envelope {
    pub endpoint: String,
    pub authorization: String,
    pub body: Vec<u8>,
}

/// Ce que devient un envoi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Delivery {
    /// Le service a pris le message.
    Accepted,
    /// L'appareil ne reçoit plus rien : la personne a retiré son accord ou Hublot.
    DeviceGone,
    /// Rien n'est parti, pour cette raison (en anglais, pour les journaux).
    Failed(String),
}

/// Transporte un message jusqu'à un appareil.
#[async_trait]
pub trait PushService: Send + Sync {
    async fn post(&self, envelope: Envelope) -> Delivery;
}

/// Origine du service qui tient cette adresse, ou `None` si Hublot ne le connaît pas.
///
/// L'adresse vient du navigateur de la personne, et le serveur y envoie une requête :
/// une autre adresse lui ferait frapper n'importe où, son propre réseau compris.
pub fn origin(endpoint: &str) -> Option<String> {
    let url = Url::parse(endpoint).ok()?;
    let host = url.host_str()?;
    let known = host == "fcm.googleapis.com"
        || [
            ".push.services.mozilla.com",
            ".push.apple.com",
            ".notify.windows.com",
        ]
        .iter()
        .any(|suffix| host.ends_with(suffix));
    let plain = url.port().is_none() && url.username().is_empty() && url.password().is_none();
    (url.scheme() == "https" && known && plain).then(|| url.origin().ascii_serialization())
}

/// Les vrais services, en HTTPS.
pub struct BrowserPush {
    http: reqwest::Client,
}

impl BrowserPush {
    pub fn new() -> Self {
        Self::with(reqwest::Client::builder())
    }

    fn with(builder: reqwest::ClientBuilder) -> Self {
        // Le même fournisseur TLS que les autres appels sortants.
        let _ = rustls::crypto::ring::default_provider().install_default();
        let http = builder
            .https_only(true)
            // Une redirection mènerait hors des services connus.
            .redirect(redirect::Policy::none())
            .timeout(TIMEOUT)
            .build()
            .expect("the push client configuration is static and valid");
        Self { http }
    }
}

impl Default for BrowserPush {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl PushService for BrowserPush {
    /// Seul le statut de la réponse compte : son contenu n'est jamais lu.
    async fn post(&self, envelope: Envelope) -> Delivery {
        let sent = self
            .http
            .post(&envelope.endpoint)
            .header(AUTHORIZATION, envelope.authorization)
            .header(CONTENT_ENCODING, "aes128gcm")
            .header("TTL", TIME_TO_LIVE)
            .body(envelope.body)
            .send()
            .await;
        match sent.map(|response| response.status()) {
            Ok(status) if status.is_success() => Delivery::Accepted,
            Ok(StatusCode::NOT_FOUND | StatusCode::GONE) => Delivery::DeviceGone,
            Ok(status) => Delivery::Failed(format!("the service answered {}", status.as_u16())),
            // L'erreur complète contient l'adresse de l'appareil : elle reste ici.
            Err(err) if err.is_timeout() => Delivery::Failed("timeout".to_owned()),
            Err(_) => Delivery::Failed("the service is unreachable".to_owned()),
        }
    }
}

/// Développement et tests : tout est accepté, rien ne part.
pub struct DemoPush;

#[async_trait]
impl PushService for DemoPush {
    async fn post(&self, _envelope: Envelope) -> Delivery {
        Delivery::Accepted
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::AsyncWriteExt;

    use super::*;
    use crate::test_tls::{TestServer, read_until};

    #[test]
    fn only_the_known_services_are_accepted() {
        for endpoint in [
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/abc",
            "https://web.push.apple.com/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=abc",
        ] {
            assert!(origin(endpoint).is_some(), "{endpoint}");
        }
        assert_eq!(
            origin("https://fcm.googleapis.com/fcm/send/abc").unwrap(),
            "https://fcm.googleapis.com"
        );
        for endpoint in [
            "http://fcm.googleapis.com/fcm/send/abc",
            "https://fcm.googleapis.com:8443/fcm/send/abc",
            "https://user@fcm.googleapis.com/fcm/send/abc",
            "https://fcm.googleapis.com.example.com/abc",
            "https://evilpush.apple.com/abc",
            "https://push.apple.com/abc",
            "https://localhost/abc",
            "https://127.0.0.1/abc",
            "https://db:5432/",
            "fcm.googleapis.com/fcm/send/abc",
            "",
        ] {
            assert!(origin(endpoint).is_none(), "{endpoint}");
        }
    }

    const HOST: &str = "fcm.googleapis.com";

    /// Un faux service, à la place du vrai : il note la demande et répond `answer`.
    async fn post_to(answer: &'static str) -> (Delivery, String) {
        let server = TestServer::start(HOST).await;
        let push = BrowserPush::with(
            reqwest::Client::builder()
                .no_proxy()
                .add_root_certificate(reqwest::Certificate::from_der(&server.certificate).unwrap())
                .resolve(HOST, server.address),
        );
        // `resolve` garde le port de l'adresse demandée : celui du faux service.
        let endpoint = format!("https://{HOST}:{}/fcm/send/abc", server.address.port());
        let envelope = Envelope {
            endpoint,
            authorization: "vapid t=a.b.c, k=d".to_owned(),
            body: b"encrypted".to_vec(),
        };
        let request = tokio::spawn(async move {
            let mut stream = server.accept_tls().await;
            let request = read_until(&mut stream, "encrypted").await;
            stream.write_all(answer.as_bytes()).await.unwrap();
            stream.shutdown().await.unwrap();
            request
        });
        let delivery = push.post(envelope).await;
        (delivery, request.await.unwrap())
    }

    #[tokio::test]
    async fn a_message_is_posted_with_its_signature() {
        let (delivery, request) =
            post_to("HTTP/1.1 201 Created\r\nContent-Length: 0\r\n\r\n").await;
        assert_eq!(delivery, Delivery::Accepted);
        assert!(request.starts_with("POST /fcm/send/abc HTTP/1.1\r\n"));
        let request = request.to_lowercase();
        for header in [
            "authorization: vapid t=a.b.c, k=d\r\n",
            "content-encoding: aes128gcm\r\n",
            "ttl: 86400\r\n",
        ] {
            assert!(request.contains(header), "{header}");
        }
    }

    #[tokio::test]
    async fn the_status_says_what_became_of_the_device() {
        let answer = "HTTP/1.1 410 Gone\r\nContent-Length: 0\r\n\r\n";
        assert_eq!(post_to(answer).await.0, Delivery::DeviceGone);
        let answer = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n";
        assert_eq!(post_to(answer).await.0, Delivery::DeviceGone);
        let answer = "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n";
        assert_eq!(
            post_to(answer).await.0,
            Delivery::Failed("the service answered 503".to_owned())
        );
        // Une redirection n'est pas suivie, et une réponse énorme n'est pas lue.
        let answer = "HTTP/1.1 307 Temporary Redirect\r\nLocation: https://example.com/\r\n\
                      Content-Length: 9999999999\r\n\r\n";
        assert_eq!(
            post_to(answer).await.0,
            Delivery::Failed("the service answered 307".to_owned())
        );
    }
}
