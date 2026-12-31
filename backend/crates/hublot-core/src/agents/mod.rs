//! Les agents de la personne : comment ils entrent, et ce qu'ils peuvent faire.
//!
//! - [`oauth`] : la demande d'accès, l'accord de la personne et les jetons (OAuth 2.1) ;
//! - [`directory`] : la fiche d'identité qu'un agent publie sur son propre site ;
//! - [`tools`] : ce qu'un agent peut lire et laisser, une fois entré ;
//! - [`searches`] : la recherche qu'il essaie, puis propose ;
//! - [`tries`] : combien d'essais il lui reste.
//!
//! Hublot AI n'est pas un agent : il travaille dans les pages, avec la clé Gemini de la
//! personne. Un agent travaille ailleurs, avec sa propre IA. L'un marche sans l'autre.
//!
//! Le protocole MCP lui-même (JSON-RPC, en-têtes, versions) est dans `hublot-api`.

pub mod directory;
pub mod oauth;
mod searches;
pub mod tools;
pub mod tries;

use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::auth;
use crate::domain::agent::{Agent, AgentCard, AgentExport, AgentSettings};
use crate::domain::enums::ProposalState;
use crate::domain::search_proposal::SearchProposal;
use crate::error::{CoreError, CoreResult};
use crate::job_search::{self, OfferSource};
use crate::repo;

/// Début d'une clé d'accès.
pub const KEY_PREFIX: &str = "hublot_";

/// Crée un agent qui entre avec une clé, et renvoie cette clé : elle ne se relira plus.
pub async fn create_with_key(
    pool: &PgPool,
    user_id: Uuid,
    settings: &AgentSettings,
    now: OffsetDateTime,
) -> CoreResult<(Agent, String)> {
    let key = auth::new_prefixed_token(KEY_PREFIX);
    let agent = repo::agents::create_with_key(pool, user_id, settings, &key.hash, now).await?;
    Ok((agent, key.value))
}

/// Agent à qui appartient cette clé ou ce jeton, si son accès tient toujours.
pub async fn authenticate(
    pool: &PgPool,
    secret: &str,
    now: OffsetDateTime,
) -> CoreResult<Option<Agent>> {
    repo::agent_secrets::find_agent(pool, &auth::hash_session_token(secret), now).await
}

/// Agents de la personne, avec leurs visites : le plus ancien d'abord.
pub async fn cards(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<AgentCard>> {
    let mut cards = Vec::new();
    for agent in repo::agents::list(pool, user_id).await? {
        cards.push(card(pool, agent).await?);
    }
    Ok(cards)
}

/// Un agent, avec ses visites.
pub async fn card(pool: &PgPool, agent: Agent) -> CoreResult<AgentCard> {
    Ok(AgentCard {
        visits: repo::agents::visits(pool, agent.id).await?,
        words: repo::agents::count_words(pool, agent.id).await?,
        agent,
    })
}

/// Propositions des agents, telles que la personne les voit : celles qui attendent sa
/// réponse, puis celles qu'elle a acceptées. Une proposition dépassée n'est plus montrée.
pub async fn proposals(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<SearchProposal>> {
    let searches = repo::job_search::list(pool, user_id).await?;
    let proposals = repo::search_proposals::list(pool, user_id).await?;
    Ok(proposals
        .into_iter()
        .map(|proposal| proposal.with_searches(&searches))
        .filter(|proposal| {
            matches!(
                proposal.state,
                ProposalState::Waiting | ProposalState::Accepted
            )
        })
        .collect())
}

/// La personne accepte une proposition. Elle est enregistrée d'abord, puis la recherche est
/// lancée. Renvoie la recherche, et faux si le service n'a pas répondu : l'enregistrement
/// tient quand même, et Hublot relancera la recherche.
pub async fn accept_proposal(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<(Uuid, bool)> {
    let search = repo::search_proposals::accept(pool, user_id, id, now).await?;
    match job_search::run(pool, source, user_id, &search, false, now).await {
        Ok(_) => Ok((search.id, true)),
        Err(CoreError::JobSearchUnavailable(reason)) => {
            tracing::warn!(error = reason, "accepted search saved without an answer");
            repo::job_search::note_failure(pool, user_id, search.id, now).await?;
            Ok((search.id, false))
        }
        Err(err) => Err(err),
    }
}

/// Les agents et tous leurs mots (export RGPD) : jamais une clé, ni son empreinte.
pub async fn export(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<AgentExport>> {
    let mut words = repo::agents::words(pool, user_id, true).await?;
    let mut proposals = repo::search_proposals::list(pool, user_id).await?;
    let mut agents = Vec::new();
    for card in cards(pool, user_id).await? {
        let (own, others) = words
            .into_iter()
            .partition(|word| word.agent_id == card.agent.id);
        words = others;
        let (proposed, others) = proposals
            .into_iter()
            .partition(|proposal| proposal.agent_id == card.agent.id);
        proposals = others;
        agents.push(AgentExport {
            card,
            messages: own,
            proposals: proposed,
        });
    }
    Ok(agents)
}
