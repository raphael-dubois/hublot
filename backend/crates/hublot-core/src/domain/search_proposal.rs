//! Recherches d'offres qu'un agent propose de créer ou de changer (contrat, section
//! 4.18). La personne accepte ou refuse dans Hublot : rien ne change avant.

use serde::Serialize;
use sqlx::types::Json;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::enums::ProposalState;
use crate::domain::job_search::{JobCriteria, StoredSearch};
use crate::domain::serde_ext::{utc_seconds, utc_seconds_opt};

/// Propositions qui attendent une réponse, pour chaque agent. Mieux vaut une ou deux
/// recherches bien réglées que dix.
pub const MAX_WAITING: usize = 3;
/// Propositions déjà répondues, gardées pour chaque agent : la personne y relit ce qui a
/// changé.
pub const MAX_ANSWERED: i64 = 20;

/// Proposition (`SearchProposal` du contrat).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct SearchProposal {
    pub id: Uuid,
    pub agent_id: Uuid,
    pub agent_name: String,
    /// Recherche à changer, ou créée une fois la proposition acceptée. `None` : pas
    /// encore créée, ou supprimée depuis.
    pub search_id: Option<Uuid>,
    /// Critères au moment de la proposition ; `None` pour une nouvelle recherche.
    pub before: Option<Json<JobCriteria>>,
    pub after: Json<JobCriteria>,
    /// Pourquoi, d'après l'agent. Texte simple, jamais mis en forme.
    pub reason: String,
    pub state: ProposalState,
    #[serde(serialize_with = "utc_seconds")]
    pub proposed_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub answered_at: Option<OffsetDateTime>,
}

impl SearchProposal {
    /// La proposition, telle qu'elle vaut avec les recherches actuelles du compte.
    ///
    /// Elle est dépassée si la recherche à changer n'est plus la même, ou n'existe plus,
    /// et si la nouvelle recherche existe déjà : l'accepter effacerait ce que la personne
    /// a choisi depuis, ou ferait un doublon.
    pub fn with_searches(mut self, searches: &[StoredSearch]) -> Self {
        let holds = match &self.before {
            Some(before) => searches
                .iter()
                .any(|search| Some(search.id) == self.search_id && search.criteria == before.0),
            None => !searches
                .iter()
                .any(|search| search.criteria.asks_the_same(&self.after)),
        };
        if self.state == ProposalState::Waiting && !holds {
            self.state = ProposalState::Outdated;
        }
        self
    }
}
