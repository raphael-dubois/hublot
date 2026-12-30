//! Ce que protège la clé du serveur : le chiffrement des clés gardées en base
//! (AES-256-GCM), l'empreinte des codes envoyés par e-mail, et la signature de ce que
//! Hublot confie à un agent pour le relire plus tard.
//!
//! - La clé de chiffrement (32 octets) vient de `ENCRYPTION_KEY`.
//! - Chaque chiffrement utilise un **nonce aléatoire** de 12 octets, stocké à
//!   côté du texte chiffré (il n'est pas secret, mais ne doit jamais resservir).
//! - L'identifiant de l'utilisateur sert de « données associées » (AAD) : un
//!   texte chiffré recopié sur la ligne d'un autre utilisateur ne se déchiffre
//!   pas. GCM authentifie aussi le contenu : toute altération est détectée.

use aes_gcm::Aes256Gcm;
use aes_gcm::aead::{Aead, KeyInit, Nonce, Payload};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ring::hmac;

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
    fingerprints: hmac::Key,
}

impl SecretBox {
    /// Construit le coffre à partir de la clé de 32 octets.
    pub fn new(key: &[u8; 32]) -> Self {
        // Une clé par usage : celle des empreintes est tirée de la première.
        let server_key = hmac::Key::new(hmac::HMAC_SHA256, key);
        let for_fingerprints = hmac::sign(&server_key, b"hublot/fingerprints/v1");
        Self {
            cipher: Aes256Gcm::new(key.into()),
            fingerprints: hmac::Key::new(hmac::HMAC_SHA256, for_fingerprints.as_ref()),
        }
    }

    /// Empreinte d'un secret trop court pour un simple hachage : un code à six chiffres
    /// se devinerait en une seconde. Sans la clé du serveur, elle n'apprend rien.
    /// `use_for` la rattache à un usage précis.
    pub fn fingerprint(&self, use_for: &str, secret: &str) -> Vec<u8> {
        // L'octet nul sépare les deux textes sans ambiguïté.
        let text = format!("{use_for}\0{secret}");
        hmac::sign(&self.fingerprints, text.as_bytes())
            .as_ref()
            .to_vec()
    }

    /// Signe un texte qui va circuler hors du serveur, dans une adresse par exemple :
    /// `<texte>.<signature>`, en base64 URL. Chacun peut le lire, personne ne peut le
    /// changer. `use_for` empêche de le faire passer pour un autre.
    pub fn sign(&self, use_for: &str, text: &str) -> String {
        let signature = self.fingerprint(use_for, text);
        format!(
            "{}.{}",
            URL_SAFE_NO_PAD.encode(text),
            URL_SAFE_NO_PAD.encode(signature)
        )
    }

    /// Relit un texte signé par [`Self::sign`] ; `None` s'il ne vient pas d'ici.
    pub fn read_signed(&self, use_for: &str, signed: &str) -> Option<String> {
        let (text, signature) = signed.split_once('.')?;
        let text = String::from_utf8(URL_SAFE_NO_PAD.decode(text).ok()?).ok()?;
        let signature = URL_SAFE_NO_PAD.decode(signature).ok()?;
        // `verify` compare en un temps constant.
        let expected = format!("{use_for}\0{text}");
        hmac::verify(&self.fingerprints, expected.as_bytes(), &signature).ok()?;
        Some(text)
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

    #[test]
    fn a_fingerprint_depends_on_the_server_key_and_the_use() {
        let secret_box = SecretBox::new(&KEY);
        let expected = secret_box.fingerprint("user-1", "012345");
        assert_eq!(secret_box.fingerprint("user-1", "012345"), expected);
        assert_ne!(secret_box.fingerprint("user-1", "012346"), expected);
        assert_ne!(secret_box.fingerprint("user-2", "012345"), expected);
        let other = SecretBox::new(&[8; 32]);
        assert_ne!(other.fingerprint("user-1", "012345"), expected);
    }

    #[test]
    fn a_signed_text_cannot_be_changed_nor_used_elsewhere() {
        let secret_box = SecretBox::new(&KEY);
        let signed = secret_box.sign("request", "{\"a\":1}");
        assert!(
            signed
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        );
        assert_eq!(
            secret_box.read_signed("request", &signed).as_deref(),
            Some("{\"a\":1}")
        );
        assert!(secret_box.read_signed("client", &signed).is_none());
        assert!(
            SecretBox::new(&[8; 32])
                .read_signed("request", &signed)
                .is_none()
        );
        let (_, signature) = signed.split_once('.').unwrap();
        let forged = format!("{}.{signature}", URL_SAFE_NO_PAD.encode("{\"a\":2}"));
        for wrong in [forged.as_str(), "", ".", "abc", &signed[1..]] {
            assert!(
                secret_box.read_signed("request", wrong).is_none(),
                "{wrong}"
            );
        }
    }
}
