//! Table `agent_secrets` : de quoi un agent entre dans Hublot. Une clé d'accès, le code
//! d'un accord, ou les jetons qu'il a donnés : seulement leur empreinte.

use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::domain::agent::{Agent, AgentSettings};
use crate::error::CoreResult;
use crate::repo::agents::{self, agent_columns};

/// Agent que la personne vient d'accepter, et le code à lui envoyer.
pub struct NewClientAgent<'a> {
    pub client_id: &'a str,
    pub host: &'a str,
    pub settings: &'a AgentSettings,
    pub code_hash: &'a [u8],
    pub redirect_uri: &'a str,
    pub code_challenge: &'a str,
    pub code_expires_at: OffsetDateTime,
}

/// Jeton à garder.
pub struct Issue<'a> {
    pub hash: &'a [u8],
    pub agent_id: Uuid,
    pub grant_id: Uuid,
    pub kind: &'a str,
    pub expires_at: OffsetDateTime,
}

/// Code ou renouvellement présenté par un agent.
#[derive(Debug, sqlx::FromRow)]
pub struct StoredSecret {
    pub grant_id: Uuid,
    pub redirect_uri: Option<String>,
    pub code_challenge: Option<String>,
    pub used_at: Option<OffsetDateTime>,
    pub client_id: String,
    #[sqlx(flatten)]
    pub agent: Agent,
}

/// Accepte un agent et garde son code. Un agent déjà connu garde ses mots et ses autres
/// accès (Claude sur un second ordinateur) : seuls son nom et ses droits changent.
pub async fn accept_client(
    pool: &PgPool,
    user_id: Uuid,
    new: &NewClientAgent<'_>,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let mut tx = agents::lock_account(pool, user_id).await?;
    let agent_id: Uuid = sqlx::query_scalar(
        "INSERT INTO agents (id, user_id, name, client_id, host, can_write, can_read_profile, \
         created_at, can_propose_searches) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         ON CONFLICT (user_id, client_id) DO UPDATE SET name = EXCLUDED.name, \
         host = EXCLUDED.host, can_write = EXCLUDED.can_write, \
         can_read_profile = EXCLUDED.can_read_profile, \
         can_propose_searches = EXCLUDED.can_propose_searches, created_at = EXCLUDED.created_at, \
         revoked_at = NULL RETURNING id",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&new.settings.name)
    .bind(new.client_id)
    .bind(new.host)
    .bind(new.settings.can_write)
    .bind(new.settings.can_read_profile)
    .bind(now)
    .bind(new.settings.can_propose_searches)
    .fetch_one(&mut *tx)
    .await?;
    agents::ensure_room(&mut tx, user_id).await?;
    sqlx::query(
        "INSERT INTO agent_secrets (secret_hash, agent_id, grant_id, kind, redirect_uri, \
         code_challenge, expires_at) VALUES ($1, $2, $3, 'code', $4, $5, $6)",
    )
    .bind(new.code_hash)
    .bind(agent_id)
    .bind(Uuid::new_v4())
    .bind(new.redirect_uri)
    .bind(new.code_challenge)
    .bind(new.code_expires_at)
    .execute(&mut *tx)
    .await?;
    Ok(tx.commit().await?)
}

/// Oublie ce qui ne vaut plus rien. Une ligne déjà prise par une autre tâche du même
/// agent attendra la prochaine fois.
pub async fn forget_expired(
    connection: &mut PgConnection,
    agent_id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query(
        "DELETE FROM agent_secrets WHERE secret_hash IN ( \
             SELECT secret_hash FROM agent_secrets WHERE agent_id = $1 AND expires_at <= $2 \
             FOR UPDATE SKIP LOCKED)",
    )
    .bind(agent_id)
    .bind(now)
    .execute(connection)
    .await?;
    Ok(())
}

/// Agent à qui appartient cette clé ou cet accès, encore valable.
pub async fn find_agent(
    pool: &PgPool,
    hash: &[u8],
    now: OffsetDateTime,
) -> CoreResult<Option<Agent>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        agent_columns!(),
        " FROM agent_secrets s JOIN agents a ON a.id = s.agent_id \
         WHERE s.secret_hash = $1 AND s.kind IN ('key', 'access') \
         AND (s.expires_at IS NULL OR s.expires_at > $2) AND a.revoked_at IS NULL"
    ))
    .bind(hash)
    .bind(now)
    .fetch_optional(pool)
    .await?)
}

/// Code ou renouvellement à échanger. Il reste verrouillé jusqu'à la fin : présenté deux
/// fois en même temps, il n'est échangé qu'une fois.
pub async fn lock(
    connection: &mut PgConnection,
    hash: &[u8],
    kind: &str,
    now: OffsetDateTime,
) -> CoreResult<Option<StoredSecret>> {
    Ok(sqlx::query_as(concat!(
        "SELECT s.grant_id, s.redirect_uri, s.code_challenge, s.used_at, a.client_id, ",
        agent_columns!(),
        " FROM agent_secrets s JOIN agents a ON a.id = s.agent_id \
         WHERE s.secret_hash = $1 AND s.kind = $2 AND s.expires_at > $3 \
         AND a.revoked_at IS NULL AND a.client_id IS NOT NULL FOR UPDATE OF s"
    ))
    .bind(hash)
    .bind(kind)
    .bind(now)
    .fetch_optional(connection)
    .await?)
}

/// Garde un jeton.
pub async fn insert(connection: &mut PgConnection, issue: &Issue<'_>) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO agent_secrets (secret_hash, agent_id, grant_id, kind, expires_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(issue.hash)
    .bind(issue.agent_id)
    .bind(issue.grant_id)
    .bind(issue.kind)
    .bind(issue.expires_at)
    .execute(connection)
    .await?;
    Ok(())
}

/// Un code ou un renouvellement vient de servir. `forget_at` : jusqu'à quand le
/// reconnaître, si c'est avant sa fin.
pub async fn mark_used(
    connection: &mut PgConnection,
    hash: &[u8],
    now: OffsetDateTime,
    forget_at: Option<OffsetDateTime>,
) -> CoreResult<()> {
    sqlx::query(
        "UPDATE agent_secrets SET used_at = $2, expires_at = least(expires_at, $3) \
         WHERE secret_hash = $1",
    )
    .bind(hash)
    .bind(now)
    .bind(forget_at)
    .execute(connection)
    .await?;
    Ok(())
}

/// Coupe tout ce qu'un accord a donné.
pub async fn delete_grant(connection: &mut PgConnection, grant_id: Uuid) -> CoreResult<()> {
    sqlx::query("DELETE FROM agent_secrets WHERE grant_id = $1")
        .bind(grant_id)
        .execute(connection)
        .await?;
    Ok(())
}
