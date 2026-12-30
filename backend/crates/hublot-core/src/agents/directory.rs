//! Fiche d'identité d'un agent (Client ID Metadata Document) : son `client_id` est une
//! adresse HTTPS de son propre site, où il dit son nom et où lui répondre.
//!
//! N'importe qui peut présenter une adresse, et c'est le serveur qui la lit : sans
//! précaution, elle le ferait frapper à son propre réseau. Seules les adresses
//! publiques, en HTTPS, sont donc lues, sans suivre de redirection.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::{StatusCode, Url, redirect};

/// Durée de la lecture, connexion comprise : la personne attend devant son écran.
const TIMEOUT: Duration = Duration::from_secs(5);
/// Taille maximale d'une fiche. La norme conseille 5 Ko.
const MAX_BYTES: usize = 32 * 1024;

/// Lit la fiche publiée à une adresse.
#[async_trait]
pub trait ClientDirectory: Send + Sync {
    /// Texte de la fiche. L'erreur, en anglais, est pour les journaux.
    async fn read(&self, address: &str) -> Result<String, String>;
}

/// Adresse où une fiche peut être lue : en HTTPS, sur un nom de domaine, avec un
/// chemin, sans port, identifiants ni fragment.
pub fn address(client_id: &str) -> Option<Url> {
    let url = Url::parse(client_id).ok()?;
    let host = url.host_str()?;
    let plain = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.path() != "/";
    let named = host.contains('.') && host.trim_matches(['[', ']']).parse::<IpAddr>().is_err();
    // Relue telle quelle : une adresse réécrite (`/a/../b`) ne serait plus la même.
    (plain && named && url.as_str() == client_id).then_some(url)
}

/// Les vrais sites.
pub struct PublishedClients {
    http: reqwest::Client,
}

impl PublishedClients {
    pub fn new() -> Self {
        Self::with(reqwest::Client::builder().dns_resolver(Arc::new(PublicOnly)))
    }

    fn with(builder: reqwest::ClientBuilder) -> Self {
        // Le même fournisseur TLS que les autres appels sortants.
        let _ = rustls::crypto::ring::default_provider().install_default();
        let http = builder
            .https_only(true)
            .redirect(redirect::Policy::none())
            // Un proxy résoudrait les noms à la place de `PublicOnly`.
            .no_proxy()
            .timeout(TIMEOUT)
            .user_agent(concat!("hublot/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("the client directory configuration is static and valid");
        Self { http }
    }
}

impl Default for PublishedClients {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ClientDirectory for PublishedClients {
    async fn read(&self, address: &str) -> Result<String, String> {
        let request = self
            .http
            .get(address)
            .header(reqwest::header::ACCEPT, "application/json");
        let mut response = request
            .send()
            .await
            .map_err(|err| format!("unreachable: {}", root_cause(&err)))?;
        if response.status() != StatusCode::OK {
            return Err(format!("answered {}", response.status().as_u16()));
        }
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|err| format!("interrupted: {}", root_cause(&err)))?
        {
            if body.len() + chunk.len() > MAX_BYTES {
                return Err("too large".to_owned());
            }
            body.extend_from_slice(&chunk);
        }
        String::from_utf8(body).map_err(|_| "not UTF-8".to_owned())
    }
}

/// Cause première d'une erreur, sans l'adresse demandée.
fn root_cause(err: &reqwest::Error) -> String {
    let mut cause: &dyn std::error::Error = err;
    while let Some(next) = cause.source() {
        cause = next;
    }
    cause.to_string()
}

/// Résout les noms, et refuse ceux qui mènent à une adresse privée. La vérification se
/// fait ici, sur l'adresse même où la connexion va s'ouvrir : un nom ne peut pas en
/// donner une bonne, puis une autre.
struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let found: Vec<SocketAddr> =
                tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if found.is_empty() || !found.iter().all(|address| is_public(address.ip())) {
                return Err("not a public address".into());
            }
            Ok(Box::new(found.into_iter()) as Addrs)
        })
    }
}

/// Vrai pour une adresse d'Internet. Dans le doute, faux.
fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_public_v4(v4),
            None => is_public_v6(v6),
        },
    }
}

fn is_public_v4(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    !(a == 0
        || a >= 224
        || address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_documentation()
        // Réseaux des opérateurs (dont Tailscale), usages réservés, bancs d'essai.
        || (a == 100 && (64..128).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (18..20).contains(&b)))
}

fn is_public_v6(address: Ipv6Addr) -> bool {
    let [a, b, ..] = address.segments();
    // Internet tient dans `2000::/3`. En dehors, et dans les plages qui enveloppent une
    // adresse IPv4 (Teredo, 6to4) ou servent d'exemple, rien n'est demandé.
    (0x2000..0x4000).contains(&a) && a != 0x2002 && !(a == 0x2001 && (b < 0x200 || b == 0xDB8))
}

#[cfg(test)]
mod tests {
    use tokio::io::AsyncWriteExt;

    use super::*;
    use crate::test_tls::{TestServer, read_until};

    #[test]
    fn an_identity_is_a_page_of_a_public_site() {
        for good in [
            "https://claude.ai/oauth/claude-code-client-metadata",
            "https://chatgpt.com/oauth/client.json",
            "https://example.com/agent?v=2",
        ] {
            assert!(address(good).is_some(), "{good}");
        }
        for wrong in [
            "http://example.com/client.json",
            "https://example.com",
            "https://example.com/",
            "https://example.com:8443/client.json",
            "https://user@example.com/client.json",
            "https://example.com/client.json#me",
            "https://example.com/a/../client.json",
            "https://EXAMPLE.com/client.json",
            "https://localhost/client.json",
            "https://db/client.json",
            "https://127.0.0.1/client.json",
            "https://[::1]/client.json",
            "https://2130706433/client.json",
            "client.json",
            "",
        ] {
            assert!(address(wrong).is_none(), "{wrong}");
        }
    }

    #[test]
    fn only_internet_addresses_are_public() {
        for public in [
            "160.79.104.10",
            "8.8.8.8",
            "2606:4700::1111",
            "::ffff:8.8.8.8",
        ] {
            assert!(is_public(public.parse().unwrap()), "{public}");
        }
        for private in [
            "0.0.0.0",
            "10.0.0.1",
            "100.100.1.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.18.0.2",
            "192.0.0.1",
            "192.168.1.10",
            "198.18.0.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::ffff:127.0.0.1",
            "64:ff9b::7f00:1",
            "2001:db8::1",
            "2001::1",
            "2002:7f00:1::",
            "fc00::1",
            "fe80::1",
            "ff02::1",
        ] {
            assert!(!is_public(private.parse().unwrap()), "{private}");
        }
    }

    #[tokio::test]
    async fn a_name_of_the_local_network_is_never_contacted() {
        let error = PublishedClients::new()
            .read("https://localhost/client.json")
            .await
            .unwrap_err();
        assert_eq!(error, "unreachable: not a public address");
    }

    const HOST: &str = "agent.example.com";

    /// Un faux site d'agent, qui répond `answer`.
    async fn read_from(answer: String) -> Result<String, String> {
        let server = TestServer::start(HOST).await;
        let directory = PublishedClients::with(
            reqwest::Client::builder()
                .add_root_certificate(reqwest::Certificate::from_der(&server.certificate).unwrap())
                .resolve(HOST, server.address),
        );
        let address = format!("https://{HOST}:{}/client.json", server.address.port());
        tokio::spawn(async move {
            let mut stream = server.accept_tls().await;
            let request = read_until(&mut stream, "\r\n\r\n").await;
            assert!(request.starts_with("GET /client.json HTTP/1.1\r\n"));
            let _ = stream.write_all(answer.as_bytes()).await;
            let _ = stream.shutdown().await;
        });
        directory.read(&address).await
    }

    #[tokio::test]
    async fn an_identity_is_read_from_the_site() {
        let answer = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}".to_owned();
        assert_eq!(read_from(answer).await.unwrap(), "{}");
    }

    #[tokio::test]
    async fn a_detour_or_a_huge_page_is_refused() {
        let elsewhere = "HTTP/1.1 302 Found\r\nLocation: https://example.com/\r\n\
                         Content-Length: 0\r\n\r\n";
        assert_eq!(
            read_from(elsewhere.to_owned()).await.unwrap_err(),
            "answered 302"
        );
        let size = MAX_BYTES + 1;
        let huge = format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {size}\r\n\r\n{}",
            " ".repeat(size)
        );
        assert_eq!(read_from(huge).await.unwrap_err(), "too large");
    }
}
