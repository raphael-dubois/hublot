//! Mémoire de carrière : réalisations au format STAR (`CareerStory`).
//!
//! STAR = Situation (contexte), Task (mission), Action (ce que j'ai fait),
//! Result (résultat mesurable). Ces histoires sont réutilisées par l'IA pour
//! préparer les entretiens, l'entretien annuel ou une négociation.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::serde_ext::{double_option, empty_as_none, utc_seconds};
use crate::domain::validate::{MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, required_text, text_list};
use crate::error::{CoreResult, Validator};

/// Nombre maximal de compétences par histoire.
const MAX_SKILLS: usize = 20;

/// Histoire STAR telle que renvoyée par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct CareerStory {
    pub id: Uuid,
    pub title: String,
    pub situation: String,
    pub task: String,
    pub action: String,
    pub result: String,
    pub skills: Vec<String>,
    pub source_note_id: Option<Uuid>,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Champs modifiables d'une histoire, déjà validés.
#[derive(Debug, Clone, PartialEq)]
pub struct StoryFields {
    pub title: String,
    pub situation: String,
    pub task: String,
    pub action: String,
    pub result: String,
    pub skills: Vec<String>,
    pub source_note_id: Option<Uuid>,
}

/// Corps de `POST /api/stories` (titre et les quatre parties STAR obligatoires).
#[derive(Debug, Default, Deserialize)]
pub struct NewStory {
    pub title: Option<String>,
    pub situation: Option<String>,
    pub task: Option<String>,
    pub action: Option<String>,
    pub result: Option<String>,
    #[serde(default)]
    pub skills: Vec<String>,
    #[serde(default)]
    pub source_note_id: Option<Uuid>,
}

impl NewStory {
    /// Valide la création d'une histoire.
    pub fn validate(self) -> CoreResult<StoryFields> {
        let mut v = Validator::new();
        let fields = StoryFields {
            title: required_text(&mut v, "title", self.title, SHORT_TEXT_MAX),
            situation: required_text(&mut v, "situation", self.situation, MEDIUM_TEXT_MAX),
            task: required_text(&mut v, "task", self.task, MEDIUM_TEXT_MAX),
            action: required_text(&mut v, "action", self.action, MEDIUM_TEXT_MAX),
            result: required_text(&mut v, "result", self.result, MEDIUM_TEXT_MAX),
            skills: text_list(&mut v, "skills", self.skills, MAX_SKILLS, 80),
            source_note_id: self.source_note_id,
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Corps de `PATCH /api/stories/{id}`.
#[derive(Debug, Default, Deserialize)]
pub struct StoryPatch {
    pub title: Option<String>,
    pub situation: Option<String>,
    pub task: Option<String>,
    pub action: Option<String>,
    pub result: Option<String>,
    pub skills: Option<Vec<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub source_note_id: Option<Option<Uuid>>,
}

impl StoryPatch {
    /// Applique le PATCH sur l'histoire existante et valide le résultat.
    pub fn apply(self, current: &CareerStory) -> CoreResult<StoryFields> {
        let mut v = Validator::new();
        let mut text = |field: &str, patch: Option<String>, old: &str, max: usize| match patch {
            None => old.to_owned(),
            some => required_text(&mut v, field, some, max),
        };
        let title = text("title", self.title, &current.title, SHORT_TEXT_MAX);
        let situation = text(
            "situation",
            self.situation,
            &current.situation,
            MEDIUM_TEXT_MAX,
        );
        let task = text("task", self.task, &current.task, MEDIUM_TEXT_MAX);
        let action = text("action", self.action, &current.action, MEDIUM_TEXT_MAX);
        let result = text("result", self.result, &current.result, MEDIUM_TEXT_MAX);
        let skills = match self.skills {
            None => current.skills.clone(),
            Some(skills) => text_list(&mut v, "skills", skills, MAX_SKILLS, 80),
        };
        v.finish()?;
        Ok(StoryFields {
            title,
            situation,
            task,
            action,
            result,
            skills,
            source_note_id: self.source_note_id.unwrap_or(current.source_note_id),
        })
    }
}

/// Paramètres de `GET /api/stories`.
#[derive(Debug, Default, Deserialize)]
pub struct StoryQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub q: Option<String>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_star_part_is_required() {
        let err = NewStory {
            title: Some("Déploiement".into()),
            ..NewStory::default()
        }
        .validate()
        .unwrap_err();
        let details = err.details().unwrap();
        for field in ["situation", "task", "action", "result"] {
            assert!(details.contains_key(field), "{field}");
        }
        assert!(!details.contains_key("title"));
    }
}
