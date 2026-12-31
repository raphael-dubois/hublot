//! Agents que la personne laisse entrer dans Hublot (contrat, section 4.18) : ChatGPT,
//! Claude, Muse ou un programme à elle, reliés par le serveur MCP.
//!
//! Un agent lit les recherches et leurs offres. Avec l'accord de la personne, il lit
//! aussi son profil et ses candidatures, lui laisse des mots et lui propose des
//! recherches. Il ne peut rien supprimer, ni écrire à personne d'autre. Ce qu'il fait est
//! dans [`crate::agents`].

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::search_proposal::SearchProposal;
use crate::domain::serde_ext::{utc_seconds, utc_seconds_opt};
use crate::domain::validate::required_text;
use crate::error::{CoreResult, Validator};

/// Agents reliés en même temps, au plus.
pub const MAX_AGENTS: i64 = 10;
/// Longueur maximale du nom d'un agent : il signe chacun de ses mots.
pub const NAME_MAX: usize = 40;
/// Longueur maximale d'un mot : deux phrases.
pub const WORD_MAX: usize = 280;
/// Mots non lus qu'un agent peut laisser. Au-delà, personne ne les lirait.
pub const MAX_UNREAD_WORDS: i64 = 10;
/// Visites gardées pour chaque agent.
pub const MAX_VISITS: i64 = 20;
/// [`Agent::host`] d'un agent installé sur l'ordinateur de la personne.
pub const LOCAL_HOST: &str = "localhost";

/// Agent relié, ou qui l'a été.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Agent {
    pub id: Uuid,
    #[serde(skip)]
    pub user_id: Uuid,
    pub name: String,
    /// Site où Hublot a envoyé son accord, ou [`LOCAL_HOST`]. `None` : l'agent entre
    /// avec une clé d'accès.
    pub host: Option<String>,
    /// Il peut laisser des mots.
    pub can_write: bool,
    /// Il peut lire le profil et les candidatures.
    pub can_read_profile: bool,
    /// Il peut proposer de créer ou de changer une recherche. La personne accepte ou
    /// refuse dans Hublot : rien ne change avant.
    pub can_propose_searches: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
    /// Quand la personne lui a coupé l'accès.
    #[serde(serialize_with = "utc_seconds_opt")]
    pub revoked_at: Option<OffsetDateTime>,
}

/// L'agent tel que les réglages le montrent (`Agent` du contrat).
#[derive(Debug, Clone, Serialize)]
pub struct AgentCard {
    #[serde(flatten)]
    pub agent: Agent,
    /// Dernières visites, la plus récente d'abord.
    pub visits: Vec<AgentVisit>,
    /// Ses mots encore présents, lus ou non.
    pub words: i64,
}

/// Visite : plusieurs demandes rapprochées.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
pub struct AgentVisit {
    #[serde(serialize_with = "utc_seconds")]
    pub started_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds")]
    pub ended_at: OffsetDateTime,
    /// Offres différentes qu'il a lues.
    pub offers: i32,
    /// Mots qu'il a laissés.
    pub words: i32,
}

/// Agent dans l'export du compte, avec ses mots et ses propositions.
#[derive(Debug, Clone, Serialize)]
pub struct AgentExport {
    #[serde(flatten)]
    pub card: AgentCard,
    pub messages: Vec<AgentWord>,
    pub proposals: Vec<SearchProposal>,
}

/// Mot laissé par un agent (`AgentWord` du contrat). Texte simple, jamais mis en forme.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AgentWord {
    pub id: Uuid,
    pub agent_id: Uuid,
    pub agent_name: String,
    pub text: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub seen_at: Option<OffsetDateTime>,
    /// Offre gardée. Un mot porte sur une offre ou sur une candidature, jamais les deux.
    pub offer_id: Option<Uuid>,
    pub application_id: Option<Uuid>,
    /// Intitulé et entreprise de cette offre ou de cette candidature.
    pub job_title: String,
    pub company: String,
}

/// Ce que la personne règle pour un agent. À la création, un droit absent est refusé ;
/// ensuite, un champ absent ne change pas.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct AgentInput {
    pub name: Option<String>,
    pub can_write: Option<bool>,
    pub can_read_profile: Option<bool>,
    pub can_propose_searches: Option<bool>,
}

/// Nom et droits d'un agent, vérifiés.
#[derive(Debug, Clone, PartialEq)]
pub struct AgentSettings {
    pub name: String,
    pub can_write: bool,
    pub can_read_profile: bool,
    pub can_propose_searches: bool,
}

impl AgentInput {
    /// Vérifie un nouvel agent. `announced` : le nom qu'il se donne lui-même.
    pub fn create(self, announced: Option<&str>) -> CoreResult<AgentSettings> {
        self.over(AgentSettings {
            name: announced.unwrap_or_default().to_owned(),
            can_write: false,
            can_read_profile: false,
            can_propose_searches: false,
        })
    }

    /// Vérifie ce qui change pour un agent déjà relié.
    pub fn change(self, current: &Agent) -> CoreResult<AgentSettings> {
        self.over(AgentSettings {
            name: current.name.clone(),
            can_write: current.can_write,
            can_read_profile: current.can_read_profile,
            can_propose_searches: current.can_propose_searches,
        })
    }

    fn over(self, current: AgentSettings) -> CoreResult<AgentSettings> {
        let mut v = Validator::new();
        let name = self.name.map_or(current.name, |name| one_line(&name));
        let settings = AgentSettings {
            name: required_text(&mut v, "name", Some(name), NAME_MAX),
            can_write: self.can_write.unwrap_or(current.can_write),
            can_read_profile: self.can_read_profile.unwrap_or(current.can_read_profile),
            can_propose_searches: self
                .can_propose_searches
                .unwrap_or(current.can_propose_searches),
        };
        v.finish()?;
        Ok(settings)
    }
}

/// Texte écrit par un agent, sur une seule ligne et sans caractère invisible : il ne
/// peut ni sauter des lignes, ni se faire passer pour un autre texte de l'écran.
pub fn one_line(text: &str) -> String {
    let visible: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .filter(|c| !is_invisible(*c))
        .collect();
    visible.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Caractères qui changent le sens de lecture ou ne se voient pas.
fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{061C}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}'
            | '\u{FEFF}'
            | '\u{E0000}'..='\u{E007F}'
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_agent_has_no_right_unless_given() {
        let settings = AgentInput::default().create(Some("Claude")).unwrap();
        assert_eq!(settings.name, "Claude");
        assert!(!settings.can_write && !settings.can_read_profile);
        assert!(!settings.can_propose_searches);

        let input = AgentInput {
            name: Some("  Mon\n agent ".to_owned()),
            can_write: Some(true),
            can_read_profile: None,
            can_propose_searches: None,
        };
        let settings = input.create(Some("Claude")).unwrap();
        assert_eq!(settings.name, "Mon agent");
        assert!(settings.can_write && !settings.can_read_profile);

        assert!(AgentInput::default().create(None).is_err());
        let long = AgentInput {
            name: Some("a".repeat(NAME_MAX + 1)),
            ..AgentInput::default()
        };
        assert!(long.create(None).is_err());
    }

    #[test]
    fn a_text_stays_on_one_line_without_hidden_characters() {
        assert_eq!(
            one_line(" À\u{200B} lire\r\n\tdemain \u{202E}! "),
            "À lire demain !"
        );
        assert_eq!(one_line("\u{202E}\n"), "");
    }
}
