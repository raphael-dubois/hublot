//! Comparaison de deux candidatures : l'avis de Hublot AI, critère par critère.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::serde_ext::utc_seconds;
use crate::error::{CoreError, CoreResult};
use crate::messages::field as msg;

/// Avis de Hublot sur deux candidatures, tel que renvoyé par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct OfferComparison {
    pub first_id: Uuid,
    pub second_id: Uuid,
    /// L'une des deux, ou `None` si aucune ne se détache.
    pub preferred_id: Option<Uuid>,
    pub summary: String,
    #[sqlx(json)]
    pub points: Vec<ComparisonPoint>,
    /// Ce qu'il faut demander aux entreprises pour trancher.
    pub questions: Vec<String>,
    /// Vrai si l'une des candidatures a été modifiée ou analysée depuis.
    pub outdated: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub compared_at: OffsetDateTime,
}

/// Un critère : ce que dit chaque annonce, et laquelle l'emporte.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ComparisonPoint {
    pub topic: String,
    /// `None` si elles se valent, ou si une annonce ne dit rien du critère.
    pub preferred_id: Option<Uuid>,
    pub comment: String,
}

/// Deux candidatures différentes, toujours rangées dans le même ordre : comparer
/// A à B ou B à A, c'est la même comparaison.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OfferPair {
    pub first: Uuid,
    pub second: Uuid,
}

impl OfferPair {
    /// `fields` : noms des deux champs dans la requête, pour dire lequel corriger.
    pub fn new(fields: [&str; 2], ids: [Option<Uuid>; 2]) -> CoreResult<Self> {
        let [first_field, second_field] = fields;
        match ids {
            [None, _] => Err(CoreError::field(first_field, msg::REQUIRED)),
            [_, None] => Err(CoreError::field(second_field, msg::REQUIRED)),
            [Some(first), Some(second)] if first == second => {
                Err(CoreError::field(second_field, msg::SAME_APPLICATION))
            }
            [Some(first), Some(second)] => Ok(Self {
                first: first.min(second),
                second: first.max(second),
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIELDS: [&str; 2] = ["first_id", "second_id"];

    #[test]
    fn a_pair_is_the_same_in_both_directions() {
        let (a, b) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let pair = OfferPair::new(FIELDS, [Some(b), Some(a)]).unwrap();
        assert_eq!((pair.first, pair.second), (a, b));
        assert_eq!(pair, OfferPair::new(FIELDS, [Some(a), Some(b)]).unwrap());
    }

    #[test]
    fn an_incomplete_pair_names_the_field_to_fix() {
        let id = Some(Uuid::from_u128(1));
        for (ids, field, message) in [
            ([None, None], "first_id", msg::REQUIRED),
            ([None, id], "first_id", msg::REQUIRED),
            ([id, None], "second_id", msg::REQUIRED),
            ([id, id], "second_id", msg::SAME_APPLICATION),
        ] {
            let err = OfferPair::new(FIELDS, ids).unwrap_err();
            assert_eq!(err.details().unwrap().get(field).unwrap(), message);
        }
    }
}
