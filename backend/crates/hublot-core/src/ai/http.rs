//! Client HTTP partagé pour les appels sortants (Gemini, LinkedIn).
//!
//! TLS est assuré par rustls avec le fournisseur cryptographique `ring`
//! (installé ici une seule fois) : pas de dépendance à OpenSSL ni à NASM, ce
//! qui simplifie la compilation sous Windows.

use std::time::Duration;

/// Construit un client HTTPS avec des délais raisonnables.
///
/// Les appels multimodaux (audio + contexte) peuvent prendre plusieurs
/// dizaines de secondes : le délai total est donc généreux.
pub fn build_client() -> reqwest::Client {
    // Ignoré si un fournisseur est déjà installé (appel idempotent).
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(90))
        .user_agent(concat!("hublot/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("the HTTP client configuration is static and valid")
}
