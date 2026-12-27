//! Aides serde partagées par les types du domaine.
//!
//! - formats imposés par le contrat, pour un horodatage (`2026-11-30T14:05:00Z`)
//!   et pour une date (`2026-11-30`) ;
//! - PATCH partiel : distinguer un champ absent d'un champ mis à `null` ;
//! - paramètres de requête facultatifs (`?status=` vide = pas de filtre).

use std::fmt::Display;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serializer, de, ser};
use time::format_description::StaticFormatDescription;
use time::macros::format_description;
use time::{Date, OffsetDateTime, UtcOffset};

const TIMESTAMP: StaticFormatDescription =
    format_description!("[year]-[month]-[day]T[hour]:[minute]:[second]Z");
const DATE: StaticFormatDescription =
    format_description!("[year padding:none]-[month padding:none]-[day padding:none]");

/// Sérialise un horodatage en UTC, à la seconde, avec le suffixe `Z`. Sans cette
/// fonction, `time` l'écrirait autrement que le contrat.
pub fn utc_seconds<S: Serializer>(
    value: &OffsetDateTime,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let utc = value.to_offset(UtcOffset::UTC);
    serializer.serialize_str(&utc.format(TIMESTAMP).map_err(ser::Error::custom)?)
}

/// Variante de [`utc_seconds`] pour un horodatage facultatif (`null` si absent).
pub fn utc_seconds_opt<S: Serializer>(
    value: &Option<OffsetDateTime>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match value {
        Some(value) => utc_seconds(value, serializer),
        None => serializer.serialize_none(),
    }
}

/// Lit une date du contrat. Un zéro oublié ou une espace en trop ne gênent pas :
/// `2026-1-5`.
pub fn parse_date(text: &str) -> Result<Date, time::error::Parse> {
    let parts: Vec<&str> = text.split('-').map(str::trim).collect();
    Date::parse(&parts.join("-"), DATE)
}

/// Date facultative d'un corps JSON : absente ou `null` → `None`.
/// À utiliser avec `#[serde(default, deserialize_with = "optional_date")]`.
pub fn optional_date<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Date>, D::Error> {
    Option::<String>::deserialize(deserializer)?
        .map(|text| parse_date(&text).map_err(de::Error::custom))
        .transpose()
}

/// [`double_option`] pour une date.
pub fn double_option_date<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<Date>>, D::Error> {
    optional_date(deserializer).map(Some)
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

/// [`empty_as_none`] pour une date.
pub fn empty_as_no_date<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Date>, D::Error> {
    Option::<String>::deserialize(deserializer)?
        .filter(|text| !text.trim().is_empty())
        .map(|text| parse_date(&text).map_err(de::Error::custom))
        .transpose()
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
    use serde::Serialize;
    use time::macros::{date, datetime};

    #[derive(Serialize)]
    struct Stamp {
        #[serde(serialize_with = "utc_seconds")]
        at: OffsetDateTime,
    }

    #[derive(Deserialize)]
    struct Patch {
        #[serde(default, deserialize_with = "double_option")]
        notes: Option<Option<String>>,
        #[serde(default, deserialize_with = "double_option_date")]
        applied_at: Option<Option<Date>>,
    }

    #[test]
    fn timestamps_use_the_contract_format() {
        // En UTC, et sans arrondir à la seconde suivante.
        for at in [
            datetime!(2026-11-30 14:05:00 UTC),
            datetime!(2026-11-30 15:05:00.999_999 +1),
        ] {
            let json = serde_json::to_string(&Stamp { at }).unwrap();
            assert_eq!(json, r#"{"at":"2026-11-30T14:05:00Z"}"#);
        }
    }

    #[test]
    fn dates_are_written_one_way_and_read_in_several() {
        for text in ["2026-01-05", "2026-1-5", " 2026-01-05 ", "2026 - 01 - 05"] {
            let json = serde_json::to_string(&parse_date(text).unwrap()).unwrap();
            assert_eq!(json, r#""2026-01-05""#, "{text}");
        }
        for text in [
            "",
            "2026-02-30",
            "05/01/2026",
            "20260105",
            "20266-01-05",
            "2026-01-05T00:00:00Z",
        ] {
            assert!(parse_date(text).is_err(), "{text}");
        }
        // Au-delà de quatre chiffres, une année a besoin d'un signe.
        let far = parse_date("+12345-01-05").unwrap();
        assert_eq!(serde_json::to_string(&far).unwrap(), r#""+12345-01-05""#);
    }

    #[test]
    fn double_option_distinguishes_missing_and_null() {
        let missing: Patch = serde_json::from_str("{}").unwrap();
        let null: Patch = serde_json::from_str(r#"{"notes":null,"applied_at":null}"#).unwrap();
        let value: Patch =
            serde_json::from_str(r#"{"notes":"hi","applied_at":"2026-11-30"}"#).unwrap();
        assert_eq!((missing.notes, missing.applied_at), (None, None));
        assert_eq!((null.notes, null.applied_at), (Some(None), Some(None)));
        assert_eq!(value.notes, Some(Some("hi".to_owned())));
        assert_eq!(value.applied_at, Some(Some(date!(2026 - 11 - 30))));
    }
}
