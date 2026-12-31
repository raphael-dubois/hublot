//! Table `agent_search_proposals` : les recherches que les agents proposent de créer ou de
//! changer, et la réponse de la personne.
//!
//! Aucune fonction d'ici n'écrit dans une recherche à la demande d'un agent : seule
//! [`accept`], que la personne appelle avec sa session, le fait.

use sqlx::{PgConnection, PgExecutor, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::agent::Agent;
use crate::domain::enums::ProposalState;
use crate::domain::job_search::{JobCriteria, NewSearch, StoredSearch};
use crate::domain::search_proposal::{MAX_ANSWERED, MAX_WAITING, SearchProposal};
use crate::error::{CoreError, CoreResult};
use crate::messages::error as msg;
use crate::repo::job_search;

/// Colonnes d'un [`SearchProposal`], lues dans `agent_search_proposals p` et `agents a`.
macro_rules! select_proposals {
    () => {
        "SELECT p.id, p.agent_id, a.name AS agent_name, p.search_id, p.before, p.after, \
         p.reason, p.state, p.proposed_at, p.answered_at \
         FROM agent_search_proposals p JOIN agents a ON a.id = p.agent_id \
         WHERE a.user_id = $1"
    };
}

/// Propositions de tous les agents du compte, les plus récentes d'abord. Celles d'un agent
/// coupé, ou privé de ce droit, n'attendent plus de réponse : elles n'y sont pas.
pub async fn list(executor: impl PgExecutor<'_>, user_id: Uuid) -> CoreResult<Vec<SearchProposal>> {
    Ok(sqlx::query_as(concat!(
        select_proposals!(),
        " AND (p.state <> 'waiting' OR (a.can_propose_searches AND a.revoked_at IS NULL)) \
         ORDER BY p.proposed_at DESC, p.id"
    ))
    .bind(user_id)
    .fetch_all(executor)
    .await?)
}

/// Recherche qu'un agent propose, déjà vérifiée.
pub struct NewProposal<'a> {
    /// Recherche à changer, telle que l'agent l'a lue ; `None` pour une nouvelle.
    pub search: Option<&'a StoredSearch>,
    pub after: &'a JobCriteria,
    pub reason: &'a str,
}

/// Ce que devient une proposition.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// Elle attend la réponse de la personne. Elle remplace la précédente de cet agent sur
    /// la même recherche.
    Waiting(Uuid),
    /// La personne a retiré ce droit à l'agent, ou l'a coupé.
    NotAllowed,
    /// La recherche a changé pendant que l'agent préparait sa proposition.
    Outdated,
    /// Trop de propositions de cet agent attendent déjà une réponse.
    TooMany,
}

/// Garde une proposition. Aucune recherche ne change.
pub async fn propose(
    pool: &PgPool,
    agent: &Agent,
    new: &NewProposal<'_>,
    now: OffsetDateTime,
) -> CoreResult<Outcome> {
    let mut tx = job_search::lock_account(pool, agent.user_id).await?;
    let allowed: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM agents WHERE id = $1 AND user_id = $2 \
         AND can_propose_searches AND revoked_at IS NULL)",
    )
    .bind(agent.id)
    .bind(agent.user_id)
    .fetch_one(&mut *tx)
    .await?;
    if !allowed {
        return Ok(Outcome::NotAllowed);
    }
    let searches = job_search::list(&mut *tx, agent.user_id).await?;
    if let Some(read) = new.search
        && !searches
            .iter()
            .any(|search| search.id == read.id && search.criteria == read.criteria)
    {
        return Ok(Outcome::Outdated);
    }
    let search_id = new.search.map(|search| search.id);
    let mut waiting = 0;
    let mut replaced = Vec::new();
    for proposal in list(&mut *tx, agent.user_id).await? {
        if proposal.agent_id != agent.id || proposal.state != ProposalState::Waiting {
            continue;
        }
        let same_subject = match search_id {
            Some(_) => proposal.search_id == search_id,
            None => proposal.before.is_none() && proposal.after.asks_the_same(new.after),
        };
        let proposal = proposal.with_searches(&searches);
        if same_subject || proposal.state == ProposalState::Outdated {
            replaced.push(proposal.id);
        } else {
            waiting += 1;
        }
    }
    if waiting >= MAX_WAITING {
        return Ok(Outcome::TooMany);
    }
    sqlx::query("DELETE FROM agent_search_proposals WHERE agent_id = $1 AND id = ANY($2)")
        .bind(agent.id)
        .bind(replaced)
        .execute(&mut *tx)
        .await?;
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO agent_search_proposals (id, agent_id, search_id, before, after, reason, \
         state, proposed_at) VALUES ($1, $2, $3, $4, $5, $6, 'waiting', $7)",
    )
    .bind(id)
    .bind(agent.id)
    .bind(search_id)
    .bind(new.search.map(|search| sqlx::types::Json(&search.criteria)))
    .bind(sqlx::types::Json(new.after))
    .bind(new.reason)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Waiting(id))
}

/// La personne accepte : la recherche est créée, ou prend ses nouveaux critères, avant
/// même que le service réponde. Rien d'autre ne bouge : son nom, son alerte et ses offres
/// restent. Renvoie la recherche, à lancer.
///
/// `404` si cette proposition n'attend plus de réponse, `409` si la recherche a changé
/// depuis, `422` au-delà de dix recherches.
pub async fn accept(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<StoredSearch> {
    let mut tx = job_search::lock_account(pool, user_id).await?;
    let proposal = list(&mut *tx, user_id)
        .await?
        .into_iter()
        .find(|proposal| proposal.id == id && proposal.state == ProposalState::Waiting)
        .ok_or(CoreError::NotFound)?;
    let searches = job_search::list(&mut *tx, user_id).await?;
    let proposal = proposal.with_searches(&searches);
    if proposal.state == ProposalState::Outdated {
        return Err(CoreError::Conflict(msg::PROPOSAL_OUTDATED));
    }
    let after = proposal.after.0;
    let search_id = match proposal.search_id {
        Some(search_id) => {
            job_search::keep_result(&mut tx, user_id, search_id, &after, false, None).await?;
            search_id
        }
        None => {
            job_search::ensure_room(searches.len())?;
            let search = NewSearch {
                name: None,
                alerts: true,
                criteria: after,
            };
            job_search::insert(&mut tx, user_id, &search, false, None, now).await?
        }
    };
    answer(
        &mut tx,
        proposal.agent_id,
        id,
        ProposalState::Accepted,
        Some(search_id),
        now,
    )
    .await?;
    let search = job_search::get(&mut *tx, user_id, search_id).await?;
    tx.commit().await?;
    Ok(search)
}

/// La personne refuse : rien ne change. `404` si cette proposition n'attend plus de
/// réponse.
pub async fn refuse(pool: &PgPool, user_id: Uuid, id: Uuid, now: OffsetDateTime) -> CoreResult<()> {
    let mut tx = job_search::lock_account(pool, user_id).await?;
    let proposal = list(&mut *tx, user_id)
        .await?
        .into_iter()
        .find(|proposal| proposal.id == id && proposal.state == ProposalState::Waiting)
        .ok_or(CoreError::NotFound)?;
    let state = ProposalState::Refused;
    answer(
        &mut tx,
        proposal.agent_id,
        id,
        state,
        proposal.search_id,
        now,
    )
    .await?;
    Ok(tx.commit().await?)
}

/// Note la réponse, et oublie les plus anciennes de cet agent.
async fn answer(
    connection: &mut PgConnection,
    agent_id: Uuid,
    id: Uuid,
    state: ProposalState,
    search_id: Option<Uuid>,
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query(
        "UPDATE agent_search_proposals SET state = $3, search_id = $4, answered_at = $5 \
         WHERE agent_id = $1 AND id = $2",
    )
    .bind(agent_id)
    .bind(id)
    .bind(state)
    .bind(search_id)
    .bind(now)
    .execute(&mut *connection)
    .await?;
    sqlx::query(
        "DELETE FROM agent_search_proposals WHERE agent_id = $1 AND state <> 'waiting' \
         AND id NOT IN (SELECT id FROM agent_search_proposals \
             WHERE agent_id = $1 AND state <> 'waiting' \
             ORDER BY answered_at DESC, id LIMIT $2)",
    )
    .bind(agent_id)
    .bind(MAX_ANSWERED)
    .execute(connection)
    .await?;
    Ok(())
}
