//! Tables `job_searches`, `job_offers` et `job_search_offers` : les recherches de la
//! personne, les offres gardées une seule fois par compte, et laquelle a trouvé quoi.
//! Tout est filtré par `user_id`, sauf ce que lit et range la tâche de fond.

use sqlx::postgres::PgArguments;
use sqlx::query::Query;
use sqlx::{PgConnection, PgExecutor, PgPool, Postgres, Transaction};
use time::{Date, OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::job_search::{
    JobCriteria, MAX_OFFERS, MAX_SEARCHES, NewSearch, SearchChange, StoredSearch, search_link,
};
use crate::domain::notification::Notification;
use crate::error::{CoreError, CoreResult};
use crate::job_search::{
    Found, KeptOffer, StoredOffer, UnseenOffer, announcement, compare_with_known,
};
use crate::messages::field;
use crate::repo::notifications;

/// Une offre écartée, ou gardée par un agent, est oubliée après deux mois : l'annonce
/// n'est plus en ligne.
const HIDDEN_DAYS: i64 = 60;
/// Une alerte part après « presque » douze heures : la recherche de 7 h revient le
/// soir même, puis à 7 h le lendemain, sans glisser d'un quart d'heure par jour.
const ALERT_AFTER_MINUTES: i64 = 11 * 60 + 30;
/// Sans visite depuis plus longtemps, les alertes attendent le retour de la personne.
const VISIT_DAYS: i64 = 30;

// ---------------------------------------------------------------------------
// Lire
// ---------------------------------------------------------------------------

macro_rules! select_searches {
    () => {
        "SELECT s.id, s.name, s.query, s.place, s.town_code, s.radius_km, s.contract_type, \
         s.posted_within_days, s.sites, s.alerts, s.truncated, s.searched_at, s.created_at, \
         (SELECT count(*) FROM job_search_offers r JOIN job_offers o ON o.id = r.offer_id \
          WHERE r.search_id = s.id AND r.exact AND NOT o.seen AND NOT o.hidden) AS new_offers \
         FROM job_searches s WHERE s.user_id = $1"
    };
}

macro_rules! offer_columns {
    () => {
        "o.id, o.seen, o.hidden, o.announced, o.external_id, o.title, o.company, \
         o.contract_type, o.remote_policy, o.salary, o.site, o.site_key, o.source, o.url, \
         o.posted_on"
    };
}

/// Offres du compte, hors de toute recherche : leur distance est celle de la recherche
/// à laquelle elles répondent le mieux. `$text` dit quoi lire à la place du texte.
macro_rules! select_offers {
    ($text:literal) => {
        concat!(
            "SELECT ",
            offer_columns!(),
            ", o.location, best.distance_km, coalesce(best.exact, false) AS exact, ",
            $text,
            " AS offer_text FROM job_offers o LEFT JOIN LATERAL ( \
                 SELECT r.distance_km, r.exact FROM job_search_offers r \
                 WHERE r.offer_id = o.id ORDER BY r.exact DESC, r.distance_km NULLS LAST LIMIT 1 \
             ) best ON true WHERE o.user_id = $1"
        )
    };
}

/// Recherches de la personne, de la plus ancienne à la plus récente.
pub async fn list(executor: impl PgExecutor<'_>, user_id: Uuid) -> CoreResult<Vec<StoredSearch>> {
    Ok(
        sqlx::query_as(concat!(select_searches!(), " ORDER BY s.created_at, s.id"))
            .bind(user_id)
            .fetch_all(executor)
            .await?,
    )
}

/// Une recherche de la personne, sinon `404`.
pub async fn get(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    id: Uuid,
) -> CoreResult<StoredSearch> {
    sqlx::query_as(concat!(select_searches!(), " AND s.id = $2"))
        .bind(user_id)
        .bind(id)
        .fetch_optional(executor)
        .await?
        .ok_or(CoreError::NotFound)
}

/// Offres à montrer pour une recherche : les exactes d'abord, les plus récentes en
/// tête.
pub async fn list_visible(
    pool: &PgPool,
    user_id: Uuid,
    search_id: Uuid,
) -> CoreResult<Vec<StoredOffer>> {
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        offer_columns!(),
        ", o.offer_text, r.location, r.distance_km, r.exact \
         FROM job_search_offers r JOIN job_offers o ON o.id = r.offer_id \
         WHERE o.user_id = $1 AND r.search_id = $2 AND NOT o.hidden \
         ORDER BY r.exact DESC, o.posted_on DESC NULLS LAST, o.title, o.id"
    ))
    .bind(user_id)
    .bind(search_id)
    .fetch_all(pool)
    .await?)
}

/// Une offre de la personne, même écartée. `404` si elle n'existe plus.
pub async fn find(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<StoredOffer> {
    sqlx::query_as(concat!(select_offers!("o.offer_text"), " AND o.id = $2"))
        .bind(user_id)
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(CoreError::NotFound)
}

/// Offres du compte avec leur texte, même écartées, pour reconnaître celles qui
/// arrivent.
pub async fn list_known(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
) -> CoreResult<Vec<StoredOffer>> {
    Ok(sqlx::query_as(select_offers!("o.offer_text"))
        .bind(user_id)
        .fetch_all(executor)
        .await?)
}

/// Offres que la personne a écartées, les plus récentes d'abord. Leur texte n'est pas
/// gardé.
pub async fn list_dismissed(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<StoredOffer>> {
    Ok(sqlx::query_as(concat!(
        select_offers!("''"),
        " AND o.hidden ORDER BY o.posted_on DESC NULLS LAST, o.title, o.id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Offres du compte à comparer entre elles, ou seulement celles que la personne n'a
/// pas vues. L'empreinte de leur texte suffit : mille annonces pèsent plusieurs Mo.
pub async fn list_comparable(
    pool: &PgPool,
    user_id: Uuid,
    unseen_only: bool,
) -> CoreResult<Vec<StoredOffer>> {
    Ok(sqlx::query_as(concat!(
        select_offers!("md5(o.offer_text)"),
        " AND NOT (o.seen AND $2)"
    ))
    .bind(user_id)
    .bind(unseen_only)
    .fetch_all(pool)
    .await?)
}

/// Offres trouvées par cette recherche.
pub async fn offer_ids(pool: &PgPool, user_id: Uuid, search_id: Uuid) -> CoreResult<Vec<Uuid>> {
    Ok(sqlx::query_scalar(
        "SELECT o.id FROM job_search_offers r JOIN job_offers o ON o.id = r.offer_id \
         WHERE o.user_id = $1 AND r.search_id = $2",
    )
    .bind(user_id)
    .bind(search_id)
    .fetch_all(pool)
    .await?)
}

/// Nombre d'offres exactes que la personne n'a pas vues, toutes recherches confondues.
pub async fn count_new(pool: &PgPool, user_id: Uuid) -> CoreResult<i64> {
    Ok(sqlx::query_scalar(
        "SELECT count(*) FROM job_offers o \
         WHERE o.user_id = $1 AND NOT o.seen AND NOT o.hidden \
         AND EXISTS (SELECT 1 FROM job_search_offers r WHERE r.offer_id = o.id AND r.exact)",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?)
}

/// Recherches dont l'alerte est à refaire à cette heure, avec leur compte, celle qui
/// attend depuis le plus longtemps d'abord. Une recherche encore sans réponse est due
/// tout de suite.
///
/// Une alerte part entre 7 h et 21 h à Paris. Le dernier départ est à 20 h 50 : un
/// passage dure moins de dix minutes.
pub async fn list_due(pool: &PgPool, now: OffsetDateTime) -> CoreResult<Vec<(Uuid, Uuid)>> {
    Ok(sqlx::query_as(
        "SELECT s.user_id, s.id FROM job_searches s JOIN users u ON u.id = s.user_id \
         WHERE s.alerts AND (s.searched_at IS NULL OR s.searched_at <= $2) \
         AND u.last_visit_at > $3 \
         AND ($1 AT TIME ZONE 'Europe/Paris')::time >= time '07:00' \
         AND ($1 AT TIME ZONE 'Europe/Paris')::time < time '20:50' \
         ORDER BY greatest(s.searched_at, s.failed_at) NULLS FIRST, s.id",
    )
    .bind(now)
    .bind(alert_limit(now))
    .bind(now - SignedDuration::days(VISIT_DAYS))
    .fetch_all(pool)
    .await?)
}

/// Une recherche plus ancienne que ce moment mérite une alerte.
pub fn alert_limit(now: OffsetDateTime) -> OffsetDateTime {
    now - SignedDuration::minutes(ALERT_AFTER_MINUTES)
}

// ---------------------------------------------------------------------------
// Ce que la personne fait
// ---------------------------------------------------------------------------

/// La personne a vu ces offres : elles ne sont plus nouvelles.
pub async fn mark_seen(pool: &PgPool, user_id: Uuid, ids: &[Uuid]) -> CoreResult<()> {
    sqlx::query(
        "UPDATE job_offers SET seen = true WHERE user_id = $1 AND id = ANY($2) AND NOT seen",
    )
    .bind(user_id)
    .bind(ids)
    .execute(pool)
    .await?;
    Ok(())
}

/// Écarte des offres, ou les reprend.
pub async fn set_hidden(
    pool: &PgPool,
    user_id: Uuid,
    ids: &[Uuid],
    hidden: bool,
) -> CoreResult<()> {
    sqlx::query("UPDATE job_offers SET hidden = $3 WHERE user_id = $1 AND id = ANY($2)")
        .bind(user_id)
        .bind(ids)
        .bind(hidden)
        .execute(pool)
        .await?;
    Ok(())
}

/// Supprime une recherche, sinon `404`. Les offres qu'aucune autre n'a trouvées et ses
/// notifications partent avec elle.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid, now: OffsetDateTime) -> CoreResult<()> {
    let mut tx = lock_account(pool, user_id).await?;
    let deleted = sqlx::query("DELETE FROM job_searches WHERE user_id = $1 AND id = $2")
        .bind(user_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    forget_lost_offers(&mut *tx, Some(user_id), now).await?;
    notifications::delete_page(&mut tx, user_id, &search_link(id)).await?;
    Ok(tx.commit().await?)
}

// ---------------------------------------------------------------------------
// Garder le résultat d'une recherche
// ---------------------------------------------------------------------------

/// `422` si un compte qui a déjà `count` recherches n'a plus de place pour une autre.
pub fn ensure_room(count: usize) -> CoreResult<()> {
    if count >= MAX_SEARCHES {
        return Err(CoreError::field("name", field::TOO_MANY_JOB_SEARCHES));
    }
    Ok(())
}

/// Enregistre une nouvelle recherche et ses offres. `422` au-delà de dix recherches.
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    search: &NewSearch,
    found: Found,
    now: OffsetDateTime,
) -> CoreResult<Uuid> {
    let mut tx = lock_account(pool, user_id).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM job_searches WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await?;
    ensure_room(usize::try_from(count).unwrap_or(usize::MAX))?;
    let id = insert(&mut tx, user_id, search, found.truncated, Some(now), now).await?;
    // La personne regarde le résultat : rien n'y est nouveau.
    keep_offers(&mut tx, user_id, id, found, Arrival::Watched, now).await?;
    tx.commit().await?;
    Ok(id)
}

/// Écrit une nouvelle recherche. `searched_at` : quand le service lui a répondu.
pub(crate) async fn insert(
    connection: &mut PgConnection,
    user_id: Uuid,
    search: &NewSearch,
    truncated: bool,
    searched_at: Option<OffsetDateTime>,
    now: OffsetDateTime,
) -> CoreResult<Uuid> {
    let id = Uuid::new_v4();
    let insert = sqlx::query(
        "INSERT INTO job_searches (user_id, id, query, place, town_code, radius_km, \
         contract_type, posted_within_days, sites, truncated, searched_at, name, alerts, \
         created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
    )
    .bind(user_id)
    .bind(id);
    bind_result(insert, &search.criteria, truncated, searched_at)
        .bind(&search.name)
        .bind(search.alerts)
        .bind(now)
        .execute(connection)
        .await?;
    Ok(id)
}

/// Change une recherche, sinon `404`. De nouveaux critères arrivent toujours avec ce
/// qu'ils ont trouvé (`found`) : tout est gardé ensemble, ou rien.
pub async fn change(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    change: &SearchChange,
    found: Option<Found>,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let mut tx = lock_account(pool, user_id).await?;
    let changed = sqlx::query(
        "UPDATE job_searches SET name = CASE WHEN $3 THEN $4 ELSE name END, \
         alerts = coalesce($5, alerts) WHERE user_id = $1 AND id = $2",
    )
    .bind(user_id)
    .bind(id)
    .bind(change.name.is_some())
    .bind(change.name.as_ref().and_then(Option::as_ref))
    .bind(change.alerts)
    .execute(&mut *tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    if let (Some(criteria), Some(found)) = (&change.criteria, found) {
        keep_result(&mut tx, user_id, id, criteria, found.truncated, Some(now)).await?;
        // La personne regarde le résultat : rien n'y est nouveau.
        keep_offers(&mut tx, user_id, id, found, Arrival::Watched, now).await?;
    }
    Ok(tx.commit().await?)
}

/// Garde le résultat d'une recherche relancée, ou lancée une fois enregistrée : ce qui
/// arrive est nouveau. `alert` : annonce ces offres, dans la même transaction, et renvoie la
/// notification s'il y a de quoi.
pub async fn renew(
    pool: &PgPool,
    user_id: Uuid,
    search: &StoredSearch,
    criteria: &JobCriteria,
    found: Found,
    alert: bool,
    now: OffsetDateTime,
) -> CoreResult<Option<Notification>> {
    let mut tx = lock_account(pool, user_id).await?;
    let last = match get(&mut *tx, user_id, search.id).await {
        Err(CoreError::NotFound) => return Ok(None),
        last => last?,
    };
    // Supprimée, modifiée ou relancée ailleurs pendant que le service répondait : ce
    // résultat-ci n'a plus de sens.
    if last.searched_at != search.searched_at || last.criteria != search.criteria {
        return Ok(None);
    }
    let arrival = match search.searched_at {
        None => Arrival::First,
        Some(_) => Arrival::New {
            cut: match search.truncated {
                true => oldest_day(&mut tx, search.id).await?,
                false => None,
            },
        },
    };
    keep_result(
        &mut tx,
        user_id,
        search.id,
        criteria,
        found.truncated,
        Some(now),
    )
    .await?;
    keep_offers(&mut tx, user_id, search.id, found, arrival, now).await?;
    let notification = if alert {
        announce(&mut tx, user_id, search, now).await?
    } else {
        None
    };
    tx.commit().await?;
    Ok(notification)
}

/// Le service n'a pas répondu à cette alerte : les autres recherches passent devant au
/// prochain passage. Une demande qu'il refuse toujours ne les bloque donc pas.
pub async fn note_failure(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query("UPDATE job_searches SET failed_at = $3 WHERE user_id = $1 AND id = $2")
        .bind(user_id)
        .bind(id)
        .bind(now)
        .execute(pool)
        .await?;
    Ok(())
}

/// Commence une écriture. Le compte reste verrouillé jusqu'à la fin : deux recherches
/// terminées ensemble, qui partagent des offres, s'enregistrent l'une après l'autre.
pub(crate) async fn lock_account(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<Transaction<'static, Postgres>> {
    let mut tx = pool.begin().await?;
    let account: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await?;
    // Compte supprimé pendant que le service répondait.
    account.ok_or(CoreError::NotFound)?;
    Ok(tx)
}

/// Critères, date et ampleur du résultat, dans l'ordre des paramètres `$3` à `$11`.
fn bind_result<'q>(
    query: Query<'q, Postgres, PgArguments>,
    criteria: &'q JobCriteria,
    truncated: bool,
    searched_at: Option<OffsetDateTime>,
) -> Query<'q, Postgres, PgArguments> {
    query
        .bind(&criteria.query)
        .bind(&criteria.place)
        .bind(&criteria.town_code)
        .bind(criteria.radius_km)
        .bind(criteria.contract_type)
        .bind(criteria.posted_within_days)
        .bind(&criteria.sites)
        .bind(truncated)
        .bind(searched_at)
}

/// Écrit les critères d'une recherche. `searched_at` : quand le service leur a répondu,
/// `None` s'il ne l'a pas encore fait.
pub(crate) async fn keep_result(
    connection: &mut PgConnection,
    user_id: Uuid,
    id: Uuid,
    criteria: &JobCriteria,
    truncated: bool,
    searched_at: Option<OffsetDateTime>,
) -> CoreResult<()> {
    let update = sqlx::query(
        "UPDATE job_searches SET query = $3, place = $4, town_code = $5, radius_km = $6, \
         contract_type = $7, posted_within_days = $8, sites = $9, truncated = $10, \
         searched_at = $11 WHERE user_id = $1 AND id = $2",
    )
    .bind(user_id)
    .bind(id);
    bind_result(update, criteria, truncated, searched_at)
        .execute(connection)
        .await?;
    Ok(())
}

/// Ce que valent les offres qui arrivent dans une recherche.
#[derive(Clone, Copy, PartialEq)]
enum Arrival {
    /// La personne regarde le résultat : rien n'y est « nouveau ».
    Watched,
    /// Première réponse à des critères enregistrés avant elle : tout est nouveau, sauf ce
    /// que la personne a déjà vu ailleurs.
    First,
    /// Elles sont nouvelles, sauf celles parues jusqu'à ce jour (voir [`oldest_day`]).
    New { cut: Option<Date> },
}

impl Arrival {
    /// Vrai si la personne n'a plus à être prévenue de cette offre.
    fn is_seen(self, kept: &KeptOffer) -> bool {
        match self {
            Self::Watched => true,
            Self::First => kept.seen,
            Self::New { .. } if kept.known => kept.seen,
            Self::New { cut } => cut
                .zip(kept.offer.posted_on)
                .is_some_and(|(cut, day)| day <= cut),
        }
    }
}

/// Jour où s'arrêtait une liste coupée : le service connaît d'autres offres, plus
/// anciennes. Quand l'une de la liste s'en va, l'une d'elles prend sa place, sans être
/// nouvelle pour autant.
async fn oldest_day(connection: &mut PgConnection, search_id: Uuid) -> CoreResult<Option<Date>> {
    // Une liste pleine en un seul jour ne dit pas où elle s'arrête dans ce jour.
    Ok(sqlx::query_scalar(
        "SELECT CASE WHEN min(o.posted_on) < max(o.posted_on) THEN min(o.posted_on) \
             ELSE min(o.posted_on) - 1 END \
         FROM job_search_offers r JOIN job_offers o ON o.id = r.offer_id \
         WHERE r.search_id = $1 AND r.exact",
    )
    .bind(search_id)
    .fetch_one(connection)
    .await?)
}

/// Remplace les offres d'une recherche. Une offre déjà connue du compte garde son
/// identifiant et ce que la personne en a fait. Une offre gardée par un agent reste dans
/// sa recherche deux mois, même si la recherche a changé et ne la trouve plus.
async fn keep_offers(
    connection: &mut PgConnection,
    user_id: Uuid,
    search_id: Uuid,
    found: Found,
    arrival: Arrival,
    now: OffsetDateTime,
) -> CoreResult<()> {
    let known = list_known(&mut *connection, user_id).await?;
    // Une partie du service n'a pas répondu : les offres de la même recherche restent.
    // Oubliées, elles reviendraient « nouvelles » à la prochaine réponse complète.
    let new_criteria = !matches!(arrival, Arrival::New { .. });
    let replaces = new_criteria || !found.partial;
    if replaces {
        sqlx::query(
            "DELETE FROM job_search_offers r WHERE r.search_id = $1 \
             AND NOT EXISTS (SELECT 1 FROM agent_words w \
                 WHERE w.offer_id = r.offer_id AND w.created_at >= $2)",
        )
        .bind(search_id)
        .bind(now - SignedDuration::days(HIDDEN_DAYS))
        .execute(&mut *connection)
        .await?;
        // Ce qui reste ne répond plus à la recherche, sauf si elle le retrouve plus bas. Sa
        // distance était celle du lieu d'avant.
        sqlx::query(
            "UPDATE job_search_offers SET exact = false, \
             distance_km = CASE WHEN $2 THEN NULL ELSE distance_km END WHERE search_id = $1",
        )
        .bind(search_id)
        .bind(new_criteria)
        .execute(&mut *connection)
        .await?;
    }
    let arrived = compare_with_known(found.offers, &known);
    for kept in &arrived {
        let offer = &kept.offer;
        sqlx::query(
            "WITH offer AS ( \
                 INSERT INTO job_offers (id, user_id, external_id, title, company, location, \
                 contract_type, remote_policy, salary, site, site_key, source, url, offer_text, \
                 posted_on, seen, announced, found_at) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, \
                 $17, $18) \
                 ON CONFLICT (user_id, external_id) DO UPDATE SET title = EXCLUDED.title, \
                 company = EXCLUDED.company, location = EXCLUDED.location, \
                 contract_type = EXCLUDED.contract_type, \
                 remote_policy = EXCLUDED.remote_policy, salary = EXCLUDED.salary, \
                 site = EXCLUDED.site, site_key = EXCLUDED.site_key, source = EXCLUDED.source, \
                 url = EXCLUDED.url, offer_text = EXCLUDED.offer_text, \
                 posted_on = EXCLUDED.posted_on, seen = EXCLUDED.seen, \
                 announced = EXCLUDED.announced \
                 RETURNING id) \
             INSERT INTO job_search_offers (search_id, offer_id, location, distance_km, exact) \
             SELECT $19, id, $6, $20, $21 FROM offer \
             ON CONFLICT (search_id, offer_id) DO UPDATE SET location = EXCLUDED.location, \
             distance_km = EXCLUDED.distance_km, exact = EXCLUDED.exact",
        )
        .bind(Uuid::new_v4())
        .bind(user_id)
        .bind(&offer.external_id)
        .bind(&offer.title)
        .bind(&offer.company)
        .bind(&offer.location)
        .bind(offer.contract_type)
        .bind(offer.remote_policy)
        .bind(&offer.salary)
        .bind(&offer.site)
        .bind(offer.site_key)
        .bind(offer.source)
        .bind(&offer.url)
        .bind(&offer.text)
        .bind(offer.posted_on)
        .bind(arrival.is_seen(kept))
        .bind(kept.announced)
        .bind(now)
        .bind(search_id)
        .bind(offer.distance_km)
        .bind(offer.exact)
        .execute(&mut *connection)
        .await?;
    }
    if !replaces {
        let arrived: Vec<&str> = arrived
            .iter()
            .map(|kept| kept.offer.external_id.as_str())
            .collect();
        trim_offers(&mut *connection, search_id, &arrived, now).await?;
    }
    forget_lost_offers(&mut *connection, Some(user_id), now).await?;
    // Une offre écartée n'est gardée que pour être reconnue.
    sqlx::query(
        "UPDATE job_offers SET offer_text = '' \
         WHERE user_id = $1 AND hidden AND offer_text <> ''",
    )
    .bind(user_id)
    .execute(connection)
    .await?;
    Ok(())
}

/// Borne ce qu'une recherche garde après une réponse incomplète : ce qui vient d'arriver
/// (`arrived`), puis les offres d'avant encore assez récentes pour ses critères, cent au
/// plus en tout. Un service qui ne répond plus pendant des semaines, une clé expirée par
/// exemple, les laisserait sinon s'accumuler.
async fn trim_offers(
    connection: &mut PgConnection,
    search_id: Uuid,
    arrived: &[&str],
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query(
        "DELETE FROM job_search_offers WHERE search_id = $1 AND offer_id NOT IN ( \
             SELECT o.id FROM job_search_offers r \
             JOIN job_offers o ON o.id = r.offer_id JOIN job_searches s ON s.id = r.search_id \
             WHERE r.search_id = $1 AND NOT o.hidden \
             AND (o.external_id = ANY($2) OR o.posted_on IS NULL OR o.posted_on >= \
                 ($3 AT TIME ZONE 'Europe/Paris')::date - s.posted_within_days) \
             ORDER BY o.external_id = ANY($2) DESC, r.exact DESC, \
                 o.posted_on DESC NULLS LAST, o.id LIMIT $4)",
    )
    .bind(search_id)
    .bind(arrived)
    .bind(now)
    .bind(MAX_OFFERS as i64)
    .execute(connection)
    .await?;
    Ok(())
}

/// Oublie les offres que plus aucune recherche ne trouve, dans un compte ou dans tous.
/// Celles que la personne a écartées restent deux mois, pour ne pas revenir ; celles
/// qu'un agent a gardées pour elle aussi, pour qu'elle ait le temps de le lire.
pub async fn forget_lost_offers(
    executor: impl PgExecutor<'_>,
    user_id: Option<Uuid>,
    now: OffsetDateTime,
) -> CoreResult<()> {
    sqlx::query(
        "DELETE FROM job_offers o WHERE ($1::uuid IS NULL OR o.user_id = $1) \
         AND (NOT o.hidden OR o.found_at < $2) \
         AND NOT EXISTS (SELECT 1 FROM job_search_offers r WHERE r.offer_id = o.id) \
         AND NOT EXISTS (SELECT 1 FROM agent_words w \
             WHERE w.offer_id = o.id AND w.created_at >= $2)",
    )
    .bind(user_id)
    .bind(now - SignedDuration::days(HIDDEN_DAYS))
    .execute(executor)
    .await?;
    Ok(())
}

/// Écrit la notification des offres exactes que la personne n'a jamais vues, si l'une
/// d'elles n'a pas encore été annoncée.
async fn announce(
    connection: &mut PgConnection,
    user_id: Uuid,
    search: &StoredSearch,
    now: OffsetDateTime,
) -> CoreResult<Option<Notification>> {
    let unseen: Vec<UnseenOffer> = sqlx::query_as(
        "SELECT o.id, o.title, o.company, r.distance_km, o.announced \
         FROM job_search_offers r JOIN job_offers o ON o.id = r.offer_id \
         WHERE o.user_id = $1 AND r.search_id = $2 AND r.exact AND NOT o.seen AND NOT o.hidden \
         ORDER BY o.announced, o.posted_on DESC NULLS LAST, o.title, o.id",
    )
    .bind(user_id)
    .bind(search.id)
    .fetch_all(&mut *connection)
    .await?;
    let Some(new) = announcement(search, &unseen) else {
        return Ok(None);
    };
    let ids: Vec<Uuid> = unseen.iter().map(|offer| offer.id).collect();
    sqlx::query("UPDATE job_offers SET announced = true WHERE user_id = $1 AND id = ANY($2)")
        .bind(user_id)
        .bind(ids)
        .execute(&mut *connection)
        .await?;
    Ok(Some(
        notifications::write(connection, user_id, &new, now).await?,
    ))
}
