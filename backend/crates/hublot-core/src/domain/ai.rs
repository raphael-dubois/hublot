//! Réglages IA de l'utilisateur (`AiSettings` du contrat).

use chrono::{DateTime, Duration, NaiveDate, NaiveTime, Utc};
use serde::{Deserialize, Serialize};

use crate::domain::enums::AiProviderKind;
use crate::domain::serde_ext::utc_seconds;

/// Réponse de `GET /api/ai/settings`.
#[derive(Debug, Clone, Serialize)]
pub struct AiSettings {
    pub provider: AiProviderKind,
    pub has_own_key: bool,
    /// Les 4 derniers caractères de la clé personnelle : jamais la clé entière.
    pub key_last4: Option<String>,
    /// Toujours `false` sur le web (IA locale réservée à l'app desktop).
    pub local_available: bool,
    /// Vrai quand les réponses IA de cet utilisateur sont simulées.
    pub mock_mode: bool,
    /// `null` avec une clé personnelle (pas de quota).
    pub quota: Option<AiQuota>,
}

/// Consommation du quota quotidien de la clé Hublot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AiQuota {
    pub used: i32,
    pub limit: i32,
    #[serde(serialize_with = "utc_seconds")]
    pub resets_at: DateTime<Utc>,
}

/// Corps de `PUT /api/ai/settings`.
#[derive(Debug, Default, Deserialize)]
pub struct AiSettingsInput {
    pub provider: Option<AiProviderKind>,
    #[serde(default)]
    pub api_key: Option<String>,
}

/// Jour de quota courant : le quota est remis à zéro à minuit UTC.
pub fn quota_day(now: DateTime<Utc>) -> NaiveDate {
    now.date_naive()
}

/// Prochaine remise à zéro du quota (minuit UTC suivant).
pub fn quota_resets_at(now: DateTime<Utc>) -> DateTime<Utc> {
    (now.date_naive() + Duration::days(1))
        .and_time(NaiveTime::MIN)
        .and_utc()
}

/// Les 4 derniers caractères d'une clé, pour l'afficher sans la révéler.
pub fn last4(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn quota_resets_at_next_utc_midnight() {
        let now = Utc.with_ymd_and_hms(2026, 11, 30, 23, 59, 0).unwrap();
        assert_eq!(
            quota_resets_at(now),
            Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap()
        );
        assert_eq!(quota_day(now).to_string(), "2026-11-30");
    }

    #[test]
    fn last4_never_reveals_more() {
        assert_eq!(last4("AIzaSyABCDEF1234"), "1234");
        assert_eq!(last4("ab"), "ab");
    }
}
