//! Messages prêts à envoyer (`ApplicationMessage` du contrat) : lettre de
//! motivation, relance ou remerciement, rédigés par l'IA puis corrigés par la
//! personne.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::MessageKind;
use crate::domain::serde_ext::{double_option, empty_as_none, utc_seconds};
use crate::domain::validate::{MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, optional_text, required_text};
use crate::error::{CoreResult, Validator};
use crate::messages::field as msg;

/// Longueur maximale de l'objet.
pub const SUBJECT_MAX: usize = SHORT_TEXT_MAX;
/// Longueur maximale du message : plus de deux pages, une lettre en fait une.
pub const BODY_MAX: usize = MEDIUM_TEXT_MAX;
/// Longueur maximale de la demande de la personne (« plus court », « tutoiement »).
const INSTRUCTIONS_MAX: usize = 500;

/// Message tel que renvoyé par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ApplicationMessage {
    pub id: Uuid,
    pub application_id: Uuid,
    pub kind: MessageKind,
    pub subject: Option<String>,
    pub body: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Objet et corps d'un message, déjà vérifiés.
#[derive(Debug, Clone, PartialEq)]
pub struct MessageText {
    pub subject: Option<String>,
    pub body: String,
}

/// Paramètres de `GET /api/applications/{id}/messages`.
#[derive(Debug, Default, Deserialize)]
pub struct MessageQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

/// Corps de `POST /api/applications/{id}/messages`.
#[derive(Debug, Deserialize)]
pub struct NewMessage {
    pub kind: Option<MessageKind>,
    #[serde(default)]
    pub instructions: Option<String>,
}

/// Message demandé à l'IA, déjà vérifié.
#[derive(Debug, Clone)]
pub struct MessageOrder {
    pub kind: MessageKind,
    pub instructions: Option<String>,
}

impl NewMessage {
    pub fn validate(self) -> CoreResult<MessageOrder> {
        let mut v = Validator::new();
        v.check(self.kind.is_some(), "kind", msg::REQUIRED);
        let instructions =
            optional_text(&mut v, "instructions", self.instructions, INSTRUCTIONS_MAX);
        v.finish()?;
        Ok(MessageOrder {
            kind: self.kind.unwrap_or(MessageKind::CoverLetter),
            instructions,
        })
    }
}

/// Corps de `PATCH /api/messages/{id}`. Un objet vide ou `null` est effacé ; le
/// corps, lui, ne peut pas être vide.
#[derive(Debug, Default, Deserialize)]
pub struct MessagePatch {
    #[serde(default, deserialize_with = "double_option")]
    pub subject: Option<Option<String>>,
    pub body: Option<String>,
}

impl MessagePatch {
    /// Applique le PATCH sur le message existant et valide le résultat.
    pub fn apply(self, current: &ApplicationMessage) -> CoreResult<MessageText> {
        let mut v = Validator::new();
        let text = MessageText {
            subject: match self.subject {
                None => current.subject.clone(),
                Some(value) => optional_text(&mut v, "subject", value, SUBJECT_MAX),
            },
            body: match self.body {
                None => current.body.clone(),
                some => required_text(&mut v, "body", some, BODY_MAX),
            },
        };
        v.finish()?;
        Ok(text)
    }
}
