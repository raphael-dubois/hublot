//! Chiffrement des clés API personnelles (AES-256-GCM).
//!
//! - La clé de chiffrement (32 octets) vient de `ENCRYPTION_KEY`.
//! - Chaque chiffrement utilise un **nonce aléatoire** de 12 octets, stocké à
//!   côté du texte chiffré (il n'est pas secret, mais ne doit jamais resservir).
//! - L'identifiant de l'utilisateur sert de « données associées » (AAD) : un
//!   texte chiffré recopié sur la ligne d'un autre utilisateur ne se déchiffre
//!   pas. GCM authentifie aussi le contenu : toute altération est détectée.

use aes_gcm::Aes256Gcm;
use aes_gcm::aead::{Aead, KeyInit, Nonce, Payload};

use crate::error::{CoreError, CoreResult};

/// Taille du nonce AES-GCM, en octets.
pub const NONCE_LEN: usize = 12;

/// Texte chiffré prêt à être stocké.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sealed {
    pub nonce: Vec<u8>,
    pub ciphertext: Vec<u8>,
}

/// Coffre de chiffrement : chiffre et déchiffre avec la clé du serveur.
#[derive(Clone)]
pub struct SecretBox {
    cipher: Aes256Gcm,
}

impl SecretBox {
    /// Construit le coffre à partir de la clé de 32 octets.
    pub fn new(key: &[u8; 32]) -> Self {
        Self {
            cipher: Aes256Gcm::new(key.into()),
        }
    }

    /// Chiffre `plaintext` ; `associated_data` doit être fourni à l'identique
    /// pour déchiffrer (ici : l'identifiant de l'utilisateur).
    pub fn seal(&self, plaintext: &[u8], associated_data: &[u8]) -> CoreResult<Sealed> {
        let nonce_bytes: [u8; NONCE_LEN] = rand::random();
        let nonce = Nonce::<Aes256Gcm>::from(nonce_bytes);
        let ciphertext = self
            .cipher
            .encrypt(
                &nonce,
                Payload {
                    msg: plaintext,
                    aad: associated_data,
                },
            )
            .map_err(|_| CoreError::Internal("encryption failed".to_owned()))?;
        Ok(Sealed {
            nonce: nonce_bytes.to_vec(),
            ciphertext,
        })
    }

    /// Déchiffre ; échoue si la clé, le nonce, les données associées ou le
    /// texte chiffré ne correspondent pas.
    pub fn open(&self, sealed: &Sealed, associated_data: &[u8]) -> CoreResult<Vec<u8>> {
        let nonce_bytes: [u8; NONCE_LEN] = sealed
            .nonce
            .as_slice()
            .try_into()
            .map_err(|_| CoreError::Internal("invalid nonce length".to_owned()))?;
        self.cipher
            .decrypt(
                &Nonce::<Aes256Gcm>::from(nonce_bytes),
                Payload {
                    msg: &sealed.ciphertext,
                    aad: associated_data,
                },
            )
            .map_err(|_| CoreError::Internal("decryption failed".to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [7; 32];

    #[test]
    fn seal_then_open_round_trips() {
        let secret_box = SecretBox::new(&KEY);
        let sealed = secret_box.seal(b"AIzaSyExample", b"user-1").unwrap();
        assert_eq!(sealed.nonce.len(), NONCE_LEN);
        assert_ne!(sealed.ciphertext, b"AIzaSyExample");
        assert_eq!(
            secret_box.open(&sealed, b"user-1").unwrap(),
            b"AIzaSyExample"
        );
    }

    #[test]
    fn nonces_are_never_reused() {
        let secret_box = SecretBox::new(&KEY);
        let first = secret_box.seal(b"same", b"user").unwrap();
        let second = secret_box.seal(b"same", b"user").unwrap();
        assert_ne!(first.nonce, second.nonce);
        assert_ne!(first.ciphertext, second.ciphertext);
    }

    #[test]
    fn wrong_user_key_or_tampering_fails() {
        let secret_box = SecretBox::new(&KEY);
        let sealed = secret_box.seal(b"AIzaSyExample", b"user-1").unwrap();
        assert!(secret_box.open(&sealed, b"user-2").is_err());
        assert!(SecretBox::new(&[8; 32]).open(&sealed, b"user-1").is_err());
        let mut tampered = sealed.clone();
        tampered.ciphertext[0] ^= 1;
        assert!(secret_box.open(&tampered, b"user-1").is_err());
    }
}
