//! Table `email_alerts` : les alertes par e-mail, et l'accord de la personne. Tout est
//! filtré par `user_id`, sauf ce que lit le facteur (`hublot-api/src/postman.rs`).

use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::EmailAlertStatus;
use crate::error::CoreResult;

/// Durée de vie d'un code, en minutes.
const CODE_MINUTES: i64 = 30;
/// Essais par code.
const CODE_TRIES: i16 = 5;
/// Codes envoyés par jour.
const CODES_PER_DAY: i16 = 3;
/// Messages préparés par passage du facteur : les autres partent au suivant.
const MAILS_PER_PASS: i64 = 50;

/// Où en sont les alertes par e-mail de la personne.
pub async fn status(
    pool: &PgPool,
    user_id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<EmailAlertStatus> {
    let status: Option<EmailAlertStatus> = sqlx::query_scalar(
        "SELECT CASE \
             WHEN a.enabled_at IS NOT NULL AND a.confirmed_address = u.email THEN 'on' \
             WHEN a.code_hash IS NOT NULL AND a.code_tries < $2 AND a.code_sent_at > $3 \
                 THEN 'pending' \
             ELSE 'off' END \
         FROM email_alerts a JOIN users u ON u.id = a.user_id WHERE a.user_id = $1",
    )
    .bind(user_id)
    .bind(CODE_TRIES)
    .bind(code_limit(now))
    .fetch_optional(pool)
    .await?;
    Ok(status.unwrap_or(EmailAlertStatus::Off))
}

/// Active les e-mails si l'adresse du compte a déjà dit oui. Faux sinon.
pub async fn enable_if_confirmed(
    pool: &PgPool,
    user_id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<bool> {
    let enabled = sqlx::query(
        "UPDATE email_alerts a SET enabled_at = coalesce(a.enabled_at, $2), code_hash = NULL \
         FROM users u \
         WHERE a.user_id = $1 AND u.id = a.user_id AND a.confirmed_address = u.email",
    )
    .bind(user_id)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(enabled.rows_affected() > 0)
}

/// Coupe les e-mails, et oublie le code en attente.
pub async fn disable(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("UPDATE email_alerts SET enabled_at = NULL, code_hash = NULL WHERE user_id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Vrai si un code encore bon vient de partir : un double clic n'en envoie pas deux.
pub async fn code_just_sent(pool: &PgPool, user_id: Uuid, now: OffsetDateTime) -> CoreResult<bool> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM email_alerts WHERE user_id = $1 \
             AND code_hash IS NOT NULL AND code_tries = 0 AND code_sent_at > $2)",
    )
    .bind(user_id)
    .bind(now - SignedDuration::minutes(1))
    .fetch_one(pool)
    .await?)
}

/// Garde l'empreinte d'un nouveau code, à la place du précédent. Faux si trop de codes
/// sont déjà partis aujourd'hui.
pub async fn keep_code(
    pool: &PgPool,
    user_id: Uuid,
    hash: &[u8],
    now: OffsetDateTime,
) -> CoreResult<bool> {
    let kept = sqlx::query(
        "INSERT INTO email_alerts AS a (user_id, code_hash, code_sent_at, codes_on, codes_sent) \
         VALUES ($1, $2, $3, ($3 AT TIME ZONE 'Europe/Paris')::date, 1) \
         ON CONFLICT (user_id) DO UPDATE SET \
             code_hash = excluded.code_hash, code_sent_at = excluded.code_sent_at, \
             code_tries = 0, codes_on = excluded.codes_on, \
             codes_sent = CASE WHEN a.codes_on = excluded.codes_on THEN a.codes_sent + 1 \
                 ELSE 1 END \
         WHERE a.codes_on IS DISTINCT FROM excluded.codes_on OR a.codes_sent < $4",
    )
    .bind(user_id)
    .bind(hash)
    .bind(now)
    .bind(CODES_PER_DAY)
    .execute(pool)
    .await?;
    Ok(kept.rows_affected() > 0)
}

/// Le code n'est pas parti : il ne compte pas.
pub async fn drop_code(pool: &PgPool, user_id: Uuid, hash: &[u8]) -> CoreResult<()> {
    sqlx::query(
        "UPDATE email_alerts SET code_hash = NULL, codes_sent = codes_sent - 1 \
         WHERE user_id = $1 AND code_hash = $2",
    )
    .bind(user_id)
    .bind(hash)
    .execute(pool)
    .await?;
    Ok(())
}

/// Compte un essai, et rend l'empreinte du code attendu. `None` si aucun code n'est
/// plus valable : jamais demandé, trop vieux, ou essayé trop de fois.
pub async fn try_code(
    pool: &PgPool,
    user_id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<Option<Vec<u8>>> {
    Ok(sqlx::query_scalar(
        "UPDATE email_alerts SET code_tries = code_tries + 1 \
         WHERE user_id = $1 AND code_hash IS NOT NULL AND code_tries < $2 AND code_sent_at > $3 \
         RETURNING code_hash",
    )
    .bind(user_id)
    .bind(CODE_TRIES)
    .bind(code_limit(now))
    .fetch_optional(pool)
    .await?)
}

/// Cette adresse a dit oui : les e-mails sont actifs.
pub async fn confirm(
    pool: &PgPool,
    user_id: Uuid,
    address: &str,
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query(
        "UPDATE email_alerts SET confirmed_address = $2, enabled_at = $3, code_hash = NULL \
         WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(address)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

/// Un code envoyé avant ce moment ne vaut plus rien.
fn code_limit(now: OffsetDateTime) -> OffsetDateTime {
    now - SignedDuration::minutes(CODE_MINUTES)
}

/// Comptes à qui écrire maintenant, avec leur adresse confirmée : le matin, une fois
/// par jour, et seulement s'il y a du nouveau.
pub async fn list_due(pool: &PgPool, now: OffsetDateTime) -> CoreResult<Vec<(Uuid, String)>> {
    Ok(sqlx::query_as(
        "SELECT a.user_id, a.confirmed_address \
         FROM email_alerts a JOIN users u ON u.id = a.user_id \
         WHERE a.enabled_at IS NOT NULL AND a.confirmed_address = u.email \
         AND ($1 AT TIME ZONE 'Europe/Paris')::time >= time '08:00' \
         AND ($1 AT TIME ZONE 'Europe/Paris')::time < time '12:00' \
         AND (a.sent_on IS NULL OR a.sent_on < ($1 AT TIME ZONE 'Europe/Paris')::date) \
         AND (a.retry_at IS NULL OR a.retry_at <= $1) \
         AND EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = a.user_id \
             AND n.read_at IS NULL AND n.emailed_at IS NULL AND n.created_at > a.enabled_at) \
         ORDER BY a.user_id LIMIT $2",
    )
    .bind(now)
    .bind(MAILS_PER_PASS)
    .fetch_all(pool)
    .await?)
}

/// Le message du jour part : aucun autre avant demain.
pub async fn note_sending(pool: &PgPool, user_id: Uuid, now: OffsetDateTime) -> CoreResult<()> {
    sqlx::query(
        "UPDATE email_alerts SET sent_on = ($2 AT TIME ZONE 'Europe/Paris')::date \
         WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

/// Il est arrivé au serveur de courrier : ses échecs passés ne comptent plus.
pub async fn note_success(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("UPDATE email_alerts SET failures = 0, retry_at = NULL WHERE user_id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Il n'est pas parti : à refaire dans deux minutes, puis quatre, huit, jusqu'à une
/// heure, tant que c'est encore le matin.
pub async fn note_failure(pool: &PgPool, user_id: Uuid, now: OffsetDateTime) -> CoreResult<()> {
    sqlx::query(
        "UPDATE email_alerts SET sent_on = NULL, failures = least(failures + 1, 6), \
             retry_at = $2 + least(2 ^ (failures + 1), 60) * interval '1 minute' \
         WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}
