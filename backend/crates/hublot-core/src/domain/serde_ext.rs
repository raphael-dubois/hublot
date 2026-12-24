//! Aides serde partagées par les types du domaine.
//!
//! - format des horodatages imposé par le contrat (`2026-11-30T14:05:00Z`) ;
//! - PATCH partiel : distinguer un champ absent d'un champ mis à `null` ;
//! - paramètres de requête facultatifs (`?status=` vide = pas de filtre).

use std::fmt::Display;
use std::str::FromStr;

use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Deserializer, Serializer, de};

/// Sérialise un horodatage UTC à la seconde, avec le suffixe `Z`.
pub fn utc_seconds<S: Serializer>(value: &DateTime<Utc>, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&value.to_rfc3339_opts(SecondsFormat::Secs, true))
}

/// Variante de [`utc_seconds`] pour un horodatage facultatif (`null` si absent).
pub fn utc_seconds_opt<S: Serializer>(
    value: &Option<DateTime<Utc>>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match value {
        Some(value) => utc_seconds(value, serializer),
        None => serializer.serialize_none(),
    }
}

/// Pour un PATCH : à utiliser avec `#[serde(default, deserialize_with = "double_option")]`.
///
/// - champ absent        → `None` (on ne touche pas à la valeur) ;
/// - champ à `null`      → `Some(None)` (on efface la valeur) ;
/// - champ avec valeur   → `Some(Some(valeur))`.
pub fn double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// Paramètre de requête facultatif : absent ou vide → `None`, sinon `FromStr`.
/// À utiliser avec `#[serde(default, deserialize_with = "empty_as_none")]`.
pub fn empty_as_none<'de, T, D>(deserializer: D) -> Result<Option<T>, D::Error>
where
    T: FromStr,
    T::Err: Display,
    D: Deserializer<'de>,
{
    let raw = Option::<String>::deserialize(deserializer)?;
    match raw.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(value) => value.parse().map(Some).map_err(de::Error::custom),
    }
}

/// Paramètre de requête à plusieurs valeurs séparées par des virgules
/// (`?status=applied,interview`) : absent ou vide → liste vide.
/// À utiliser avec `#[serde(default, deserialize_with = "comma_list")]`.
pub fn comma_list<'de, T, D>(deserializer: D) -> Result<Vec<T>, D::Error>
where
    T: FromStr,
    T::Err: Display,
    D: Deserializer<'de>,
{
    let raw = Option::<String>::deserialize(deserializer)?.unwrap_or_default();
    raw.split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.parse().map_err(de::Error::custom))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use serde::Serialize;

    #[derive(Serialize)]
    struct Stamp {
        #[serde(serialize_with = "utc_seconds")]
        at: DateTime<Utc>,
    }

    #[derive(Deserialize)]
    struct Patch {
        #[serde(default, deserialize_with = "double_option")]
        notes: Option<Option<String>>,
    }

    #[test]
    fn timestamps_use_the_contract_format() {
        let at = Utc.with_ymd_and_hms(2026, 11, 30, 14, 5, 0).unwrap();
        let json = serde_json::to_string(&Stamp { at }).unwrap();
        assert_eq!(json, r#"{"at":"2026-11-30T14:05:00Z"}"#);
    }

    #[test]
    fn double_option_distinguishes_missing_and_null() {
        let missing: Patch = serde_json::from_str("{}").unwrap();
        let null: Patch = serde_json::from_str(r#"{"notes":null}"#).unwrap();
        let value: Patch = serde_json::from_str(r#"{"notes":"hi"}"#).unwrap();
        assert_eq!(missing.notes, None);
        assert_eq!(null.notes, Some(None));
        assert_eq!(value.notes, Some(Some("hi".to_owned())));
    }
}
