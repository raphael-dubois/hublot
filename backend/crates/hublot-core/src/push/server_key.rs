//! La clé du serveur, dite VAPID (RFC 8292) : elle prouve au service de notifications
//! que c'est bien ce Hublot qui écrit à un appareil qui l'a accepté.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use ring::error::Unspecified;
use ring::rand::SystemRandom;
use ring::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair};
use serde::Serialize;
use time::{OffsetDateTime, SignedDuration};

use crate::error::{CoreError, CoreResult};

/// Durée de vie d'une signature. Les services refusent plus de 24 heures.
const SIGNATURE_HOURS: i64 = 12;

/// Clé du serveur. L'application du téléphone reçoit sa partie publique, et n'accepte
/// ensuite que les messages signés avec elle.
pub struct ServerKey {
    pair: EcdsaKeyPair,
}

/// Ce que dit la signature : pour quel service, jusqu'à quand, de la part de qui.
#[derive(Serialize)]
struct Claims<'a> {
    aud: &'a str,
    exp: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    sub: Option<&'a str>,
}

impl ServerKey {
    /// Crée une clé neuve, au format PKCS#8. À chiffrer avant de la garder.
    pub fn create() -> CoreResult<Vec<u8>> {
        EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new())
            .map(|document| document.as_ref().to_vec())
            .map_err(|_| CoreError::Internal("cannot create the push key".to_owned()))
    }

    /// Relit une clé créée par [`Self::create`].
    pub fn read(document: &[u8]) -> CoreResult<Self> {
        let algorithm = &ECDSA_P256_SHA256_FIXED_SIGNING;
        EcdsaKeyPair::from_pkcs8(algorithm, document, &SystemRandom::new())
            .map(|pair| Self { pair })
            .map_err(|_| CoreError::Internal("the push key is unreadable".to_owned()))
    }

    /// Partie publique, telle que le navigateur l'attend.
    pub fn public(&self) -> String {
        BASE64.encode(self.pair.public_key())
    }

    /// En-tête `Authorization` d'un message. `service` est l'origine du service de
    /// notifications, `contact` l'adresse web de ce Hublot, à qui le service peut
    /// signaler un problème.
    pub fn authorization(
        &self,
        service: &str,
        contact: Option<&str>,
        now: OffsetDateTime,
    ) -> Result<String, Unspecified> {
        let claims = Claims {
            aud: service,
            exp: (now + SignedDuration::hours(SIGNATURE_HOURS)).unix_timestamp(),
            sub: contact,
        };
        let claims = serde_json::to_vec(&claims).map_err(|_| Unspecified)?;
        let header = br#"{"typ":"JWT","alg":"ES256"}"#;
        let signed = format!("{}.{}", BASE64.encode(header), BASE64.encode(claims));
        let signature = self.pair.sign(&SystemRandom::new(), signed.as_bytes())?;
        let signature = BASE64.encode(signature);
        Ok(format!("vapid t={signed}.{signature}, k={}", self.public()))
    }
}

#[cfg(test)]
mod tests {
    use ring::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey};

    use super::*;

    /// Vérifie un en-tête comme le fait un service de notifications, et rend ce qu'il dit.
    fn check_authorization(header: &str) -> Option<serde_json::Value> {
        let (token, key) = header.strip_prefix("vapid t=")?.split_once(", k=")?;
        let (signed, signature) = token.rsplit_once('.')?;
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, BASE64.decode(key).ok()?)
            .verify(signed.as_bytes(), &BASE64.decode(signature).ok()?)
            .ok()?;
        let (_, claims) = signed.split_once('.')?;
        serde_json::from_slice(&BASE64.decode(claims).ok()?).ok()
    }

    #[test]
    fn a_service_accepts_the_signature() {
        let key = ServerKey::read(&ServerKey::create().unwrap()).unwrap();
        assert_eq!(BASE64.decode(key.public()).unwrap().len(), 65);

        let now = OffsetDateTime::parse(
            "2026-01-05T08:00:00Z",
            &time::format_description::well_known::Rfc3339,
        )
        .unwrap();
        let header = key
            .authorization(
                "https://push.example.com",
                Some("https://hublot.example"),
                now,
            )
            .unwrap();
        let claims = check_authorization(&header).unwrap();
        assert_eq!(claims["aud"], "https://push.example.com");
        assert_eq!(claims["sub"], "https://hublot.example");
        assert_eq!(claims["exp"], now.unix_timestamp() + 12 * 3600);
        assert!(header.ends_with(&key.public()));

        // Un en-tête signé par une autre clé ne passe pas.
        let other = ServerKey::read(&ServerKey::create().unwrap()).unwrap();
        let forged = header.replace(&key.public(), &other.public());
        assert!(check_authorization(&forged).is_none());
    }

    /// L'exemple de la RFC 8292 (section 2.4) passe la même vérification.
    #[test]
    fn the_example_of_the_rfc_is_accepted() {
        let claims = check_authorization(RFC_EXAMPLE).unwrap();
        assert_eq!(claims["aud"], "https://push.example.net");
        assert_eq!(claims["sub"], "mailto:push@example.com");
    }

    const RFC_EXAMPLE: &str = "vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXh\
        hbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29\
        tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW\
        2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-\
        dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs";
}
