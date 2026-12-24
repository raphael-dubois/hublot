//! Filtres enregistrés : une recherche de candidatures gardée sous un nom.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::serde_ext::utc_seconds;
use crate::domain::validate::{URL_MAX, required_text};
use crate::error::{CoreResult, Validator};

/// Nombre maximal de filtres enregistrés par compte.
pub const MAX_SAVED_FILTERS: i64 = 20;
/// Longueur maximale du nom : il s'affiche dans un bouton.
const NAME_MAX: usize = 60;

/// Filtre enregistré, tel que renvoyé par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct SavedFilter {
    pub id: Uuid,
    pub name: String,
    /// Filtres et tri de `GET /api/applications`, écrits comme dans une adresse :
    /// `contract_type=cdi&remote_policy=remote`.
    pub query: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Nom et filtres, déjà vérifiés.
#[derive(Debug, Clone)]
pub struct SavedFilterFields {
    pub name: String,
    pub query: String,
}

/// Corps de `POST` et de `PATCH /api/saved-filters` : les deux champs sont
/// obligatoires à la création, facultatifs ensuite.
#[derive(Debug, Deserialize)]
pub struct SavedFilterInput {
    pub name: Option<String>,
    pub query: Option<String>,
}

impl SavedFilterInput {
    /// Vérifie la saisie. Un champ absent garde la valeur du filtre `current`.
    /// La lecture de `query` elle-même revient à l'API : c'est la même que celle
    /// de la liste.
    pub fn validate(self, current: Option<&SavedFilter>) -> CoreResult<SavedFilterFields> {
        let mut v = Validator::new();
        let name = self.name.or_else(|| current.map(|f| f.name.clone()));
        let query = self.query.or_else(|| current.map(|f| f.query.clone()));
        let fields = SavedFilterFields {
            name: required_text(&mut v, "name", name, NAME_MAX),
            query: required_text(&mut v, "query", query, URL_MAX),
        };
        v.finish()?;
        Ok(fields)
    }
}
