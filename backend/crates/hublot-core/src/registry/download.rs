//! Téléchargement du dernier export du registre, sur data.gouv.fr.
//!
//! L'adresse du fichier change chaque nuit : l'API du site la donne. Rien
//! d'autre que `https` vers data.gouv.fr n'est suivi, redirections comprises,
//! et la taille est bornée pendant la réception.

use std::time::Duration;

use reqwest::{Client, Url, redirect};
use serde::Deserialize;

use crate::registry::RegistryError;

/// La plus récente des ressources « export-fiches-csv » du jeu de données
/// « Répertoire national des certifications professionnelles et Répertoire
/// spécifique ». La fiche complète du jeu de données pèse 16 Mo : on l'évite.
const LATEST: &str = "https://www.data.gouv.fr/api/2/datasets/5eebbc067a14b6fecc9c9976/resources/\
                      ?page=1&page_size=1&q=export-fiches-csv";
const MAX_LISTING_BYTES: usize = 256 * 1024;
/// L'export pèse 10 Mo. Il est gardé en mémoire le temps de sa lecture : le
/// disque du conteneur est en lecture seule, et son `/tmp` est en mémoire.
const MAX_EXPORT_BYTES: usize = 40 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

#[derive(Deserialize)]
struct Listing {
    data: Vec<Resource>,
}

#[derive(Deserialize)]
struct Resource {
    url: String,
}

/// Contenu du dernier export (un zip).
pub async fn latest_export() -> Result<Vec<u8>, RegistryError> {
    let client = client()?;
    let listing = fetch(&client, LATEST, MAX_LISTING_BYTES).await?;
    let listing: Listing = serde_json::from_slice(&listing)?;
    let latest = listing
        .data
        .first()
        .ok_or_else(|| RegistryError::Format("the dataset lists no export".to_owned()))?;
    fetch(&client, &latest.url, MAX_EXPORT_BYTES).await
}

fn client() -> Result<Client, RegistryError> {
    // Ignoré si le fournisseur de chiffrement est déjà installé.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let only_data_gouv = redirect::Policy::custom(|attempt| {
        if attempt.previous().len() > MAX_REDIRECTS || !is_allowed(attempt.url()) {
            attempt.error("redirection refused")
        } else {
            attempt.follow()
        }
    });
    Ok(Client::builder()
        .https_only(true)
        .redirect(only_data_gouv)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(10 * 60))
        .user_agent(concat!("hublot/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

/// Reçoit une adresse, sans jamais garder plus de `max` octets.
async fn fetch(client: &Client, url: &str, max: usize) -> Result<Vec<u8>, RegistryError> {
    let url = Url::parse(url)
        .ok()
        .filter(is_allowed)
        .ok_or_else(|| RegistryError::Address(url.chars().take(200).collect()))?;
    let mut response = client.get(url).send().await?.error_for_status()?;
    let announced = response.content_length().unwrap_or(0);
    let mut body = Vec::with_capacity(usize::try_from(announced).unwrap_or(max).min(max));
    while let Some(piece) = response.chunk().await? {
        if body.len() + piece.len() > max {
            return Err(RegistryError::TooLarge(max));
        }
        body.extend_from_slice(&piece);
    }
    Ok(body)
}

/// `https` vers data.gouv.fr ou l'un de ses sous-domaines, sur le port habituel.
fn is_allowed(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url
            .host_str()
            .is_some_and(|host| host == "data.gouv.fr" || host.ends_with(".data.gouv.fr"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_data_gouv_fr_over_https_is_allowed() {
        let allowed = |url: &str| is_allowed(&Url::parse(url).unwrap());
        assert!(allowed(LATEST));
        assert!(allowed("https://static.data.gouv.fr/resources/export.zip"));
        for refused in [
            "http://static.data.gouv.fr/resources/export.zip",
            "https://data.gouv.fr.example.com/export.zip",
            "https://notdata.gouv.fr/export.zip",
            "https://static.data.gouv.fr:8443/export.zip",
            "https://static.data.gouv.fr@example.com/export.zip",
            "https://127.0.0.1/export.zip",
        ] {
            assert!(!allowed(refused), "{refused}");
        }
    }

    #[tokio::test]
    async fn another_address_is_refused_before_any_request() {
        let client = client().unwrap();
        let refused = fetch(&client, "https://example.com/export.zip", 10).await;
        assert!(matches!(refused, Err(RegistryError::Address(_))));
    }
}
