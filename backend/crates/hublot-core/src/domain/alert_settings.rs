//! Où la personne reçoit ses alertes, en plus de la cloche de Hublot (contrat,
//! section 4.17) : par e-mail, sur ses téléphones, ou nulle part ailleurs.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::enums::EmailAlertStatus;
use crate::domain::serde_ext::utc_seconds;
use crate::domain::validate::required_text;
use crate::error::{CoreError, CoreResult, Validator};
use crate::messages::field as msg;
use crate::push::{Address, service};

/// Appareils par compte.
pub const MAX_DEVICES: i64 = 10;
/// Page des réglages, ouverte par la première notification et par chaque e-mail.
pub const ALERT_SETTINGS_LINK: &str = "/app/settings?section=alerts";

const LABEL_MAX: usize = 60;
/// Les adresses des navigateurs font quelques centaines de caractères.
const ENDPOINT_MAX: usize = 2_000;
/// Longueurs fixées par la RFC 8291 : une clé P-256 non compressée, et 16 octets.
const PUBLIC_KEY_LENGTH: usize = 65;
const AUTH_LENGTH: usize = 16;

/// Réponse de `GET /api/alerts`.
#[derive(Debug, Clone, Serialize)]
pub struct AlertSettings {
    pub email: EmailAlerts,
    pub push: PushAlerts,
}

#[derive(Debug, Clone, Serialize)]
pub struct EmailAlerts {
    /// Faux sans serveur de courrier (`SMTP_HOST`).
    pub available: bool,
    pub status: EmailAlertStatus,
    pub address: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PushAlerts {
    /// Clé du serveur, à donner au navigateur qui accepte les notifications.
    pub public_key: String,
    pub devices: Vec<Device>,
}

/// Appareil inscrit. Son adresse et ses clés ne sortent jamais du serveur.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, sqlx::FromRow)]
pub struct Device {
    pub id: Uuid,
    pub label: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
}

/// Les mêmes réglages dans l'export du compte.
#[derive(Debug, Clone, Serialize)]
pub struct AlertSettingsExport {
    pub email: EmailAlertStatus,
    pub devices: Vec<Device>,
}

/// Corps de `PUT /api/alerts/email`.
#[derive(Debug, Deserialize)]
pub struct EmailAlertsInput {
    pub enabled: bool,
}

/// Corps de `POST /api/alerts/email/confirm`.
#[derive(Debug, Deserialize)]
pub struct CodeInput {
    pub code: String,
}

impl CodeInput {
    /// Le code, sans les espaces d'un copier-coller.
    pub fn validate(self) -> CoreResult<String> {
        let code: String = self.code.split_whitespace().collect();
        if code.len() == 6 && code.bytes().all(|byte| byte.is_ascii_digit()) {
            Ok(code)
        } else {
            Err(CoreError::field("code", msg::CODE_FORMAT))
        }
    }
}

/// Corps de `POST /api/alerts/devices` : ce que le navigateur a donné, et un nom.
#[derive(Debug, Deserialize)]
pub struct DeviceInput {
    pub endpoint: String,
    pub keys: DeviceKeysInput,
    pub label: String,
}

#[derive(Debug, Deserialize)]
pub struct DeviceKeysInput {
    pub p256dh: String,
    pub auth: String,
}

/// Appareil à inscrire, vérifié.
pub struct NewDevice {
    pub label: String,
    pub address: Address,
}

impl DeviceInput {
    pub fn validate(self) -> CoreResult<NewDevice> {
        let mut validator = Validator::new();
        let label = required_text(&mut validator, "label", Some(self.label), LABEL_MAX);
        validator.check(
            self.endpoint.len() <= ENDPOINT_MAX && service::origin(&self.endpoint).is_some(),
            "endpoint",
            msg::UNKNOWN_PUSH_SERVICE,
        );
        // Des navigateurs ajoutent les « = » que cet encodage n'a pas.
        let decode = |key: &str| BASE64.decode(key.trim_end_matches('=')).unwrap_or_default();
        let (public_key, auth) = (decode(&self.keys.p256dh), decode(&self.keys.auth));
        validator.check(
            public_key.len() == PUBLIC_KEY_LENGTH && auth.len() == AUTH_LENGTH,
            "keys",
            msg::INVALID_VALUE,
        );
        validator.finish()?;
        Ok(NewDevice {
            label,
            address: Address {
                endpoint: self.endpoint,
                public_key,
                auth,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_six_digits_with_or_without_spaces() {
        let code = |text: &str| {
            CodeInput {
                code: text.to_owned(),
            }
            .validate()
        };
        assert_eq!(code("012345").unwrap(), "012345");
        assert_eq!(code(" 012 345 ").unwrap(), "012345");
        for wrong in ["", "12345", "1234567", "12a456", "１２３４５６"] {
            assert!(code(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_device_has_a_known_address_whole_keys_and_a_name() {
        let input = |endpoint: &str, auth: &str, label: &str| DeviceInput {
            endpoint: endpoint.to_owned(),
            keys: DeviceKeysInput {
                p256dh: BASE64.encode([4; 65]) + "=",
                auth: auth.to_owned(),
            },
            label: label.to_owned(),
        };
        let (endpoint, auth) = (
            "https://fcm.googleapis.com/fcm/send/a",
            BASE64.encode([1; 16]),
        );
        let device = input(endpoint, &auth, " Chrome sur Android ")
            .validate()
            .unwrap();
        assert_eq!(device.label, "Chrome sur Android");
        assert_eq!(device.address.auth, [1; 16]);

        let long = format!("{endpoint}{}", "a".repeat(ENDPOINT_MAX));
        for (wrong, field) in [
            (input("https://example.com/a", &auth, "x"), "endpoint"),
            (input(&long, &auth, "x"), "endpoint"),
            (input(endpoint, "%%%", "x"), "keys"),
            (input(endpoint, &auth, "  "), "label"),
        ] {
            let error = wrong.validate().err().unwrap();
            assert!(error.details().unwrap().contains_key(field), "{field}");
        }
    }
}
