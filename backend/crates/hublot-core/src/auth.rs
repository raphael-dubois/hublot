//! Sécurité des comptes : hachage des mots de passe et jetons de session.
//!
//! - Mots de passe : **Argon2id** (paramètres recommandés par la crate), sel
//!   aléatoire, résultat au format PHC (`$argon2id$v=19$...`).
//! - Sessions : jeton aléatoire de 32 octets envoyé dans le cookie ; la base ne
//!   stocke que son **hash SHA-256**. Une fuite de la table `sessions` ne
//!   permet donc pas d'usurper une session.

use std::sync::LazyLock;

use argon2::Argon2;
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

use crate::error::{CoreError, CoreResult};

/// Hache un mot de passe avec Argon2id. Opération coûteuse (volontairement) :
/// à appeler hors de la boucle asynchrone (`spawn_blocking`).
pub fn hash_password(password: &str) -> CoreResult<String> {
    let hash: PasswordHash = Argon2::default()
        .hash_password(password.as_bytes())
        .map_err(|err| CoreError::Internal(format!("password hashing failed: {err}")))?;
    Ok(hash.to_string())
}

/// Vérifie un mot de passe contre un hash PHC. Un hash illisible vaut « faux ».
pub fn verify_password(password: &str, stored_hash: &str) -> bool {
    match PasswordHash::new(stored_hash) {
        Ok(parsed) => Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

/// Hash factice calculé une seule fois, utilisé quand l'e-mail est inconnu.
static DUMMY_HASH: LazyLock<String> =
    LazyLock::new(|| hash_password("hublot-dummy-password-for-timing").unwrap_or_default());

/// Effectue une vérification factice : un e-mail inconnu prend alors autant
/// de temps qu'un mot de passe faux, ce qui empêche de deviner quels e-mails
/// ont un compte en mesurant le temps de réponse.
pub fn burn_password_check(password: &str) {
    let _ = verify_password(password, &DUMMY_HASH);
}

/// Jeton de session : la valeur va dans le cookie, le hash va en base.
#[derive(Debug, Clone)]
pub struct SessionToken {
    pub value: String,
    pub hash: Vec<u8>,
}

/// Génère un nouveau jeton (32 octets aléatoires, encodés en base64 URL).
pub fn new_session_token() -> SessionToken {
    new_prefixed_token("")
}

/// Le même jeton, précédé d'un mot qui dit d'où il vient : une clé d'accès retrouvée
/// dans un fichier se reconnaît, et les outils qui cherchent les secrets la voient.
pub fn new_prefixed_token(prefix: &str) -> SessionToken {
    let bytes: [u8; 32] = rand::random();
    let value = format!("{prefix}{}", URL_SAFE_NO_PAD.encode(bytes));
    let hash = hash_session_token(&value);
    SessionToken { value, hash }
}

/// Hash SHA-256 d'un jeton reçu dans le cookie, pour le retrouver en base.
pub fn hash_session_token(value: &str) -> Vec<u8> {
    Sha256::digest(value.as_bytes()).to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_round_trip() {
        let hash = hash_password("correct horse battery").unwrap();
        assert!(hash.starts_with("$argon2id$"));
        assert!(verify_password("correct horse battery", &hash));
        assert!(!verify_password("wrong password!", &hash));
        assert!(!verify_password("anything", "not-a-phc-string"));
    }

    #[test]
    fn session_tokens_are_random_and_hashed() {
        let first = new_session_token();
        let second = new_session_token();
        assert_ne!(first.value, second.value);
        assert_eq!(first.value.len(), 43);
        assert_eq!(first.hash, hash_session_token(&first.value));
        assert_eq!(first.hash.len(), 32);
    }
}
