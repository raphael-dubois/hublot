//! Conversations avec Hublot AI, l'assistant de la colonne de droite.
//!
//! Les conversations sont gardées sur le compte : elles sont listées dans
//! l'historique de la colonne, incluses dans l'export et supprimées avec le
//! compte. Seuls les messages de la personne et les réponses de Hublot sont
//! enregistrés, jamais le contexte envoyé à l'IA.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::enums::{AssistantPage, AssistantRole};
use crate::domain::serde_ext::utc_seconds;
use crate::domain::validate::required_text;
use crate::error::{CoreResult, Validator};

/// Longueur maximale d'un message envoyé à Hublot.
pub const ASSISTANT_TEXT_MAX: usize = 4_000;
/// Longueur maximale du titre d'une conversation (tiré du premier message).
pub const CONVERSATION_TITLE_MAX: usize = 80;

/// Conversation telle que listée dans l'historique.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AssistantConversation {
    pub id: Uuid,
    pub title: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: OffsetDateTime,
}

/// Message d'une conversation.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AssistantMessage {
    pub id: Uuid,
    pub conversation_id: Uuid,
    pub role: AssistantRole,
    pub content: String,
    /// Page ouverte quand la personne a écrit (`null` pour les réponses).
    pub page: Option<AssistantPage>,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
}

/// Conversation complète : `GET /api/assistant/conversations/{id}` et export.
#[derive(Debug, Clone, Serialize)]
pub struct AssistantConversationDetail {
    #[serde(flatten)]
    pub conversation: AssistantConversation,
    pub messages: Vec<AssistantMessage>,
}

/// Page ouverte, envoyée avec chaque message.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct PageRef {
    pub kind: AssistantPage,
    /// Identifiant de la candidature (page `application`), de la simulation
    /// (page `interview_results`) ou de la première annonce (page `comparison`).
    #[serde(default)]
    pub id: Option<Uuid>,
    /// Seconde annonce (page `comparison`).
    #[serde(default)]
    pub second_id: Option<Uuid>,
}

/// Corps de `POST /api/assistant/messages`.
#[derive(Debug, Deserialize)]
pub struct AssistantMessageInput {
    /// Conversation à poursuivre ; absente pour en commencer une.
    #[serde(default)]
    pub conversation_id: Option<Uuid>,
    pub text: Option<String>,
    #[serde(default)]
    pub page: Option<PageRef>,
}

/// Message validé, prêt à être envoyé à Hublot.
#[derive(Debug, Clone)]
pub struct AssistantAsk {
    pub conversation_id: Option<Uuid>,
    pub text: String,
    pub page: AssistantPage,
    pub page_id: Option<Uuid>,
    /// Seconde annonce d'une comparaison.
    pub second_id: Option<Uuid>,
}

impl AssistantMessageInput {
    /// Valide le message : texte obligatoire, 4 000 caractères au plus.
    pub fn validate(self) -> CoreResult<AssistantAsk> {
        let mut v = Validator::new();
        let text = required_text(&mut v, "text", self.text, ASSISTANT_TEXT_MAX);
        v.finish()?;
        let page = self.page.unwrap_or(PageRef {
            kind: AssistantPage::Other,
            id: None,
            second_id: None,
        });
        let (page_id, second_id) = match page.kind {
            AssistantPage::Application | AssistantPage::InterviewResults => (page.id, None),
            AssistantPage::Comparison => (page.id, page.second_id),
            _ => (None, None),
        };
        Ok(AssistantAsk {
            conversation_id: self.conversation_id,
            text,
            page: page.kind,
            page_id,
            second_id,
        })
    }
}

/// Titre d'une nouvelle conversation : la première ligne du premier message,
/// coupée à 80 caractères.
pub fn conversation_title(first_message: &str) -> String {
    let line = first_message
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    let mut words = line.split_whitespace();
    let mut title = String::new();
    for word in words.by_ref() {
        let extra = usize::from(!title.is_empty()) + word.chars().count();
        if title.chars().count() + extra > CONVERSATION_TITLE_MAX - 1 {
            if title.is_empty() {
                title = word.chars().take(CONVERSATION_TITLE_MAX - 1).collect();
            }
            title.push('…');
            return title;
        }
        if !title.is_empty() {
            title.push(' ');
        }
        title.push_str(word);
    }
    title
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_title_is_the_first_line_cut_on_a_word() {
        assert_eq!(
            conversation_title("\n  Que dois-je relancer ?\nMerci"),
            "Que dois-je relancer ?"
        );
        let long = "mot ".repeat(40);
        let title = conversation_title(&long);
        assert!(title.ends_with('…'));
        assert!(title.chars().count() <= CONVERSATION_TITLE_MAX);
        assert!(!title.contains("  "));
        let one_word = "a".repeat(200);
        assert_eq!(
            conversation_title(&one_word).chars().count(),
            CONVERSATION_TITLE_MAX
        );
    }

    #[test]
    fn a_message_needs_text_and_keeps_ids_only_where_they_mean_something() {
        let input: AssistantMessageInput = serde_json::from_value(serde_json::json!({
            "text": "  Bonjour  ",
            "page": { "kind": "dashboard", "id": "7b1d6a8e-4f8f-4bd0-9a8a-1a2b3c4d5e6f" }
        }))
        .unwrap();
        let ask = input.validate().unwrap();
        assert_eq!(ask.text, "Bonjour");
        assert_eq!(ask.page, AssistantPage::Dashboard);
        assert_eq!(ask.page_id, None);

        let empty: AssistantMessageInput =
            serde_json::from_value(serde_json::json!({ "text": "   " })).unwrap();
        assert!(empty.validate().is_err());

        let too_long: AssistantMessageInput = serde_json::from_value(
            serde_json::json!({ "text": "x".repeat(ASSISTANT_TEXT_MAX + 1) }),
        )
        .unwrap();
        assert!(too_long.validate().is_err());
    }
}
