//! Tables `agents`, `agent_visits` et `agent_words` : qui la personne a laissé entrer,
//! ses passages, et ce qu'il lui a laissé.

use sqlx::{PgConnection, PgPool, Postgres, Transaction};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use crate::domain::agent::{
    Agent, AgentSettings, AgentVisit, AgentWord, MAX_AGENTS, MAX_UNREAD_WORDS, MAX_VISITS,
};
use crate::error::{CoreError, CoreResult};
use crate::messages::field;

/// Sans demande pendant une demi-heure, la visite est finie.
const VISIT_PAUSE: Duration = Duration::minutes(30);
/// Un agent qui passe toutes les dix minutes ferait sinon une seule visite sans fin.
const VISIT_MAX: Duration = Duration::hours(2);
/// Sur une candidature, un nouveau mot attend une semaine après la lecture du précédent.
const SAME_SUBJECT: Duration = Duration::days(7);

/// Colonnes d'un [`Agent`], lues dans la table `agents a`.
macro_rules! agent_columns {
    () => {
        "a.id, a.user_id, a.name, a.host, a.can_write, a.can_read_profile, \
         a.can_propose_searches, a.created_at, a.revoked_at"
    };
}
pub(crate) use agent_columns;

/// Commence une écriture. Le compte reste verrouillé jusqu'à la fin : deux agents
/// acceptés ensemble ne dépassent pas la limite.
pub(crate) async fn lock_account(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<Transaction<'static, Postgres>> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

/// `422` si le compte a trop d'agents, celui qui vient d'être écrit compris.
pub(crate) async fn ensure_room(connection: &mut PgConnection, user_id: Uuid) -> CoreResult<()> {
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM agents WHERE user_id = $1 AND revoked_at IS NULL")
            .bind(user_id)
            .fetch_one(connection)
            .await?;
    if count > MAX_AGENTS {
        return Err(CoreError::field("name", field::TOO_MANY_AGENTS));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

/// Agents du compte, même coupés, du plus ancien au plus récent.
pub async fn list(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Agent>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        agent_columns!(),
        " FROM agents a WHERE a.user_id = $1 ORDER BY a.created_at, a.id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Un agent du compte, sinon `404`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<Agent> {
    sqlx::query_as(concat!(
        "SELECT ",
        agent_columns!(),
        " FROM agents a WHERE a.user_id = $1 AND a.id = $2"
    ))
    .bind(user_id)
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Agent déjà connu sous cette identité, même coupé.
pub async fn find_by_client(
    pool: &PgPool,
    user_id: Uuid,
    client_id: &str,
) -> CoreResult<Option<Agent>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        agent_columns!(),
        " FROM agents a WHERE a.user_id = $1 AND a.client_id = $2"
    ))
    .bind(user_id)
    .bind(client_id)
    .fetch_optional(pool)
    .await?)
}

/// Crée un agent qui entre avec une clé. `422` au-delà de dix agents.
pub async fn create_with_key(
    pool: &PgPool,
    user_id: Uuid,
    settings: &AgentSettings,
    key_hash: &[u8],
    now: OffsetDateTime,
) -> CoreResult<Agent> {
    let mut tx = lock_account(pool, user_id).await?;
    let agent: Agent = sqlx::query_as(concat!(
        "INSERT INTO agents AS a (id, user_id, name, can_write, can_read_profile, created_at, \
         can_propose_searches) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ",
        agent_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&settings.name)
    .bind(settings.can_write)
    .bind(settings.can_read_profile)
    .bind(now)
    .bind(settings.can_propose_searches)
    .fetch_one(&mut *tx)
    .await?;
    ensure_room(&mut tx, user_id).await?;
    sqlx::query(
        "INSERT INTO agent_secrets (secret_hash, agent_id, grant_id, kind) \
         VALUES ($1, $2, $3, 'key')",
    )
    .bind(key_hash)
    .bind(agent.id)
    .bind(Uuid::new_v4())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(agent)
}

/// Change le nom et les droits d'un agent : ils valent dès sa prochaine demande.
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    settings: &AgentSettings,
) -> CoreResult<Agent> {
    sqlx::query_as(concat!(
        "UPDATE agents a SET name = $3, can_write = $4, can_read_profile = $5, \
         can_propose_searches = $6 WHERE a.user_id = $1 AND a.id = $2 RETURNING ",
        agent_columns!()
    ))
    .bind(user_id)
    .bind(id)
    .bind(&settings.name)
    .bind(settings.can_write)
    .bind(settings.can_read_profile)
    .bind(settings.can_propose_searches)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Coupe l'accès d'un agent, tout de suite et partout. Ses mots restent.
pub async fn revoke(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<Agent> {
    let mut tx = pool.begin().await?;
    let agent: Option<Agent> = sqlx::query_as(concat!(
        "UPDATE agents a SET revoked_at = coalesce(a.revoked_at, $3) \
         WHERE a.user_id = $1 AND a.id = $2 RETURNING ",
        agent_columns!()
    ))
    .bind(user_id)
    .bind(id)
    .bind(now)
    .fetch_optional(&mut *tx)
    .await?;
    let agent = agent.ok_or(CoreError::NotFound)?;
    sqlx::query("DELETE FROM agent_secrets WHERE agent_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(agent)
}

/// Oublie un agent : son accès, ses visites et ses mots. `404` s'il n'existe pas.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let deleted = sqlx::query("DELETE FROM agents WHERE user_id = $1 AND id = $2")
        .bind(user_id)
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Visites
// ---------------------------------------------------------------------------

/// Dernières visites d'un agent, la plus récente d'abord.
pub async fn visits(pool: &PgPool, agent_id: Uuid) -> CoreResult<Vec<AgentVisit>> {
    Ok(sqlx::query_as(
        "SELECT started_at, ended_at, cardinality(offers) AS offers, words \
         FROM agent_visits WHERE agent_id = $1 ORDER BY ended_at DESC, id LIMIT $2",
    )
    .bind(agent_id)
    .bind(MAX_VISITS)
    .fetch_all(pool)
    .await?)
}

/// Note ce qu'un agent vient de faire, dans sa visite en cours ou dans une nouvelle.
pub async fn note_visit(
    pool: &PgPool,
    agent_id: Uuid,
    offers: &[Uuid],
    words: i32,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let mut tx = pool.begin().await?;
    // Deux demandes arrivées ensemble ne font pas deux visites.
    sqlx::query("SELECT id FROM agents WHERE id = $1 FOR NO KEY UPDATE")
        .bind(agent_id)
        .execute(&mut *tx)
        .await?;
    let continued = sqlx::query(
        "UPDATE agent_visits SET ended_at = $2, words = words + $4, \
         offers = ARRAY(SELECT DISTINCT unnest(offers || $3)) \
         WHERE id = (SELECT id FROM agent_visits WHERE agent_id = $1 \
             AND ended_at > $5 AND started_at > $6 ORDER BY ended_at DESC LIMIT 1)",
    )
    .bind(agent_id)
    .bind(now)
    .bind(offers)
    .bind(words)
    .bind(now - VISIT_PAUSE)
    .bind(now - VISIT_MAX)
    .execute(&mut *tx)
    .await?;
    if continued.rows_affected() == 0 {
        sqlx::query(
            "INSERT INTO agent_visits (id, agent_id, started_at, ended_at, offers, words) \
             VALUES ($1, $2, $3, $3, $4, $5)",
        )
        .bind(Uuid::new_v4())
        .bind(agent_id)
        .bind(now)
        .bind(offers)
        .bind(words)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "DELETE FROM agent_visits WHERE agent_id = $1 AND id NOT IN ( \
                 SELECT id FROM agent_visits WHERE agent_id = $1 \
                 ORDER BY ended_at DESC, id LIMIT $2)",
        )
        .bind(agent_id)
        .bind(MAX_VISITS)
        .execute(&mut *tx)
        .await?;
    }
    Ok(tx.commit().await?)
}

// ---------------------------------------------------------------------------
// Mots
// ---------------------------------------------------------------------------

/// Ce sur quoi porte un mot.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Subject {
    Offer(Uuid),
    Application(Uuid),
}

/// Ce que devient un mot.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Left,
    /// Mis à la place du précédent, que la personne n'avait pas lu.
    Replaced,
    /// Elle a déjà lu un mot de cet agent sur ce sujet.
    AlreadyRead,
    /// Trop de mots de cet agent attendent d'être lus.
    TooMany,
}

/// Laisse un mot. Le sujet doit appartenir au compte de l'agent : c'est à l'appelant de
/// le vérifier.
///
/// Un agent n'a pas de mémoire sûre : il redirait la même chose à chaque visite. Sur une
/// offre, il ne parle donc qu'une fois ; sur une candidature, une fois par semaine.
pub async fn leave_word(
    pool: &PgPool,
    agent_id: Uuid,
    subject: Subject,
    text: &str,
    now: OffsetDateTime,
) -> CoreResult<Outcome> {
    let (offer_id, application_id) = match subject {
        Subject::Offer(id) => (Some(id), None),
        Subject::Application(id) => (None, Some(id)),
    };
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM agents WHERE id = $1 FOR NO KEY UPDATE")
        .bind(agent_id)
        .execute(&mut *tx)
        .await?;
    let previous: Option<(Uuid, Option<OffsetDateTime>)> = sqlx::query_as(
        "SELECT id, seen_at FROM agent_words \
         WHERE agent_id = $1 AND (offer_id = $2 OR application_id = $3)",
    )
    .bind(agent_id)
    .bind(offer_id)
    .bind(application_id)
    .fetch_optional(&mut *tx)
    .await?;
    let outcome = match previous {
        Some((_, None)) => Outcome::Replaced,
        _ => Outcome::Left,
    };
    match previous {
        Some((_, Some(seen_at))) if offer_id.is_some() || now - seen_at < SAME_SUBJECT => {
            return Ok(Outcome::AlreadyRead);
        }
        Some((id, _)) => {
            sqlx::query(
                "UPDATE agent_words SET text = $2, created_at = $3, seen_at = NULL WHERE id = $1",
            )
            .bind(id)
            .bind(text)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        }
        None => {
            sqlx::query(
                "INSERT INTO agent_words (id, agent_id, offer_id, application_id, text, \
                 created_at) VALUES ($1, $2, $3, $4, $5, $6)",
            )
            .bind(Uuid::new_v4())
            .bind(agent_id)
            .bind(offer_id)
            .bind(application_id)
            .bind(text)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        }
    }
    let unread: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM agent_words w LEFT JOIN job_offers o ON o.id = w.offer_id \
         WHERE w.agent_id = $1 AND w.seen_at IS NULL AND o.hidden IS NOT TRUE",
    )
    .bind(agent_id)
    .fetch_one(&mut *tx)
    .await?;
    if unread > MAX_UNREAD_WORDS {
        // La transaction est annulée quand `tx` disparaît.
        return Ok(Outcome::TooMany);
    }
    tx.commit().await?;
    Ok(outcome)
}

/// Mots de tous les agents du compte, même coupés, les plus récents d'abord.
/// `all` : ceux des offres écartées aussi.
pub async fn words(pool: &PgPool, user_id: Uuid, all: bool) -> CoreResult<Vec<AgentWord>> {
    Ok(sqlx::query_as(
        "SELECT w.id, w.agent_id, a.name AS agent_name, w.text, w.created_at, w.seen_at, \
         w.offer_id, w.application_id, coalesce(o.title, p.job_title) AS job_title, \
         coalesce(o.company, p.company) AS company \
         FROM agent_words w JOIN agents a ON a.id = w.agent_id \
         LEFT JOIN job_offers o ON o.id = w.offer_id \
         LEFT JOIN applications p ON p.id = w.application_id \
         WHERE a.user_id = $1 AND ($2 OR o.hidden IS NOT TRUE) \
         ORDER BY w.created_at DESC, w.id",
    )
    .bind(user_id)
    .bind(all)
    .fetch_all(pool)
    .await?)
}

/// Nombre de mots d'un agent.
pub async fn count_words(pool: &PgPool, agent_id: Uuid) -> CoreResult<i64> {
    Ok(
        sqlx::query_scalar("SELECT count(*) FROM agent_words WHERE agent_id = $1")
            .bind(agent_id)
            .fetch_one(pool)
            .await?,
    )
}

/// La personne a lu ce mot. `404` s'il n'est pas à elle.
pub async fn mark_word_seen(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let seen = sqlx::query(
        "UPDATE agent_words w SET seen_at = coalesce(w.seen_at, $3) \
         FROM agents a WHERE a.id = w.agent_id AND a.user_id = $1 AND w.id = $2",
    )
    .bind(user_id)
    .bind(id)
    .bind(now)
    .execute(pool)
    .await?;
    if seen.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}
