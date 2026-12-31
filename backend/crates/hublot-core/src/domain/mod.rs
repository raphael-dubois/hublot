//! Types métier de Hublot : objets du contrat, saisies validées et énumérations.
//!
//! Les objets renvoyés par l'API (`User`, `Application`…) dérivent `Serialize`
//! (forme JSON exacte du contrat) et `sqlx::FromRow` (lecture depuis la base).
//! Les saisies (`NewApplication`, `ApplicationPatch`…) dérivent `Deserialize`
//! et exposent une méthode `validate()`/`apply()` qui renvoie des champs propres.

pub mod agent;
pub mod ai;
pub mod alert_settings;
pub mod application;
pub mod application_filter;
pub mod application_message;
pub mod assistant;
pub mod certification;
pub mod dashboard;
pub mod enums;
pub mod interview;
pub mod job_search;
pub mod note;
pub mod notification;
pub mod offer_comparison;
pub mod priority;
pub mod profile;
pub mod saved_filter;
pub mod search_proposal;
pub mod search_review;
pub mod serde_ext;
pub mod similar;
pub mod skill;
pub mod story;
pub mod user;
pub mod validate;

pub use enums::*;

use serde::Serialize;

/// Liste paginée du contrat : `{ "items": [...], "total": <int> }`.
#[derive(Debug, Clone, Serialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: i64,
}

/// Pagination `?limit=` (défaut 50, max 200) et `?offset=` (défaut 0).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pagination {
    pub limit: i64,
    pub offset: i64,
}

impl Pagination {
    /// Taille de page par défaut.
    pub const DEFAULT_LIMIT: i64 = 50;
    /// Taille de page maximale.
    pub const MAX_LIMIT: i64 = 200;

    /// Applique les valeurs par défaut et ramène les valeurs hors bornes dans
    /// l'intervalle autorisé (plus tolérant qu'une erreur pour le frontend).
    pub fn new(limit: Option<i64>, offset: Option<i64>) -> Self {
        Self {
            limit: limit
                .unwrap_or(Self::DEFAULT_LIMIT)
                .clamp(1, Self::MAX_LIMIT),
            offset: offset.unwrap_or(0).max(0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pagination_defaults_and_bounds() {
        assert_eq!(
            Pagination::new(None, None),
            Pagination {
                limit: 50,
                offset: 0
            }
        );
        assert_eq!(
            Pagination::new(Some(500), Some(-3)),
            Pagination {
                limit: 200,
                offset: 0
            }
        );
        assert_eq!(Pagination::new(Some(0), Some(10)).limit, 1);
    }
}
