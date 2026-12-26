//! Appeler un service d'offres : en `https`, avec un délai et une taille bornée. Une
//! erreur ne dit jamais ce qui était cherché.

use std::time::Duration;

use reqwest::{Client, RequestBuilder, Response, Url, redirect};
use serde::de::DeserializeOwned;

use crate::domain::validate::URL_MAX;
use crate::job_search::SourceError;

/// Cent annonces pèsent rarement plus de 1 Mo.
const MAX_BYTES: usize = 8 * 1024 * 1024;

/// Client d'un service d'offres : seulement en `https`, sans suivre de redirection.
pub fn client() -> Client {
    // Ignoré si le fournisseur de chiffrement est déjà installé.
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder()
        .https_only(true)
        .redirect(redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("hublot/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("the HTTP client configuration is static and valid")
}

/// Réponse JSON d'un service. Sa taille est bornée pendant la réception.
pub async fn answer<T: DeserializeOwned>(request: RequestBuilder) -> Result<T, SourceError> {
    let response = request.send().await.and_then(Response::error_for_status);
    let mut response = response.map_err(failed)?;
    let mut body = Vec::new();
    while let Some(piece) = response.chunk().await.map_err(failed)? {
        if body.len() + piece.len() > MAX_BYTES {
            return Err(SourceError("the answer is too large".to_owned()));
        }
        body.extend_from_slice(&piece);
    }
    serde_json::from_slice(&body).map_err(|err| SourceError(format!("unreadable answer: {err}")))
}

/// Raison d'un échec, sans l'adresse : elle contient ce que la personne cherche.
fn failed(err: reqwest::Error) -> SourceError {
    SourceError(match err.status() {
        Some(status) => format!("the service answered {status}"),
        None => err.without_url().to_string(),
    })
}

/// Adresse qui finira dans un lien : rien d'autre que `https` n'est accepté.
pub fn link(text: &str) -> Option<String> {
    Url::parse(text)
        .ok()
        .filter(|url| url.scheme() == "https" && url.has_host())
        .map(String::from)
        .filter(|url| url.len() <= URL_MAX)
}

/// Faux service sur cette machine, pour les tests des clients.
#[cfg(test)]
pub mod fake {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc::{Receiver, channel};

    use reqwest::{Client, Url};

    /// Donne ces réponses l'une après l'autre, et retient les demandes reçues : leur
    /// première ligne et leurs en-têtes.
    pub fn service(answers: Vec<(&'static str, String)>) -> (Client, Url, Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/search", listener.local_addr().unwrap());
        let (asked, requests) = channel();
        std::thread::spawn(move || {
            for (status, body) in answers {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = Vec::new();
                let mut piece = [0; 4096];
                while !request.ends_with(b"\r\n\r\n") {
                    let read = stream.read(&mut piece).unwrap();
                    request.extend_from_slice(&piece[..read]);
                }
                // Un test qui ne regarde pas les demandes ne les attend plus.
                let _ = asked.send(String::from_utf8(request).unwrap());
                write!(
                    stream,
                    "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = Client::builder().no_proxy().build().unwrap();
        (client, Url::parse(&address).unwrap(), requests)
    }
}
