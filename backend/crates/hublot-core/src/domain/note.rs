//! Notes du journal de bord (`Note` du contrat).
//!
//! Règle de confidentialité : une note `is_private` n'est **jamais** envoyée à
//! l'IA. Ce module ne fait que la stocker ; le filtrage est appliqué dans
//! `repo::notes` (requêtes de contexte) et dans le constructeur de contexte IA.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::enums::NoteKind;
use crate::domain::serde_ext::{double_option, empty_as_none, utc_seconds, utc_seconds_opt};
use crate::domain::validate::{LONG_TEXT_MAX, SHORT_TEXT_MAX, required_text, text_list};
use crate::error::{CoreResult, Validator};

/// Nombre maximal de tags par note.
const MAX_TAGS: usize = 20;

/// Note telle que renvoyée par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Note {
    pub id: Uuid,
    pub title: String,
    pub content: String,
    pub kind: NoteKind,
    pub application_id: Option<Uuid>,
    pub is_private: bool,
    pub tags: Vec<String>,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub stories_extracted_at: Option<DateTime<Utc>>,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Champs modifiables d'une note, déjà validés.
#[derive(Debug, Clone)]
pub struct NoteFields {
    pub title: String,
    pub content: String,
    pub kind: NoteKind,
    pub application_id: Option<Uuid>,
    pub is_private: bool,
    pub tags: Vec<String>,
}

/// Corps de `POST /api/notes` (`title` et `content` obligatoires).
#[derive(Debug, Deserialize)]
pub struct NewNote {
    pub title: Option<String>,
    pub content: Option<String>,
    #[serde(default)]
    pub kind: Option<NoteKind>,
    #[serde(default)]
    pub application_id: Option<Uuid>,
    #[serde(default)]
    pub is_private: Option<bool>,
    #[serde(default)]
    pub tags: Vec<String>,
}

impl NewNote {
    /// Valide la création : `kind` vaut `general`, `is_private` vaut `false` par défaut.
    pub fn validate(self) -> CoreResult<NoteFields> {
        let mut v = Validator::new();
        let fields = NoteFields {
            title: required_text(&mut v, "title", self.title, SHORT_TEXT_MAX),
            content: required_text(&mut v, "content", self.content, LONG_TEXT_MAX),
            kind: self.kind.unwrap_or(NoteKind::General),
            application_id: self.application_id,
            is_private: self.is_private.unwrap_or(false),
            tags: text_list(&mut v, "tags", self.tags, MAX_TAGS, 40),
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Corps de `PATCH /api/notes/{id}`.
#[derive(Debug, Default, Deserialize)]
pub struct NotePatch {
    pub title: Option<String>,
    pub content: Option<String>,
    pub kind: Option<NoteKind>,
    #[serde(default, deserialize_with = "double_option")]
    pub application_id: Option<Option<Uuid>>,
    pub is_private: Option<bool>,
    pub tags: Option<Vec<String>>,
}

impl NotePatch {
    /// Applique le PATCH sur la note existante et valide le résultat.
    pub fn apply(self, current: &Note) -> CoreResult<NoteFields> {
        let mut v = Validator::new();
        let fields = NoteFields {
            title: match self.title {
                None => current.title.clone(),
                some => required_text(&mut v, "title", some, SHORT_TEXT_MAX),
            },
            content: match self.content {
                None => current.content.clone(),
                some => required_text(&mut v, "content", some, LONG_TEXT_MAX),
            },
            kind: self.kind.unwrap_or(current.kind),
            application_id: self.application_id.unwrap_or(current.application_id),
            is_private: self.is_private.unwrap_or(current.is_private),
            tags: match self.tags {
                None => current.tags.clone(),
                Some(tags) => text_list(&mut v, "tags", tags, MAX_TAGS, 40),
            },
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Paramètres de `GET /api/notes`.
#[derive(Debug, Default, Deserialize)]
pub struct NoteQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub kind: Option<NoteKind>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub application_id: Option<Uuid>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub q: Option<String>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}
