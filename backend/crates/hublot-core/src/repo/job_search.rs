//! Tables `job_searches` et `job_offers` : la recherche de la personne et les
//! offres trouvées, toujours filtrées par `user_id`.

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::job_search::{JobCriteria, LastSearch};
use crate::error::{CoreError, CoreResult};
use crate::job_search::{Found, StoredOffer, compare_with_known};

/// Une offre écartée est oubliée après deux mois : l'annonce n'est plus en ligne.
const HIDDEN_DAYS: i32 = 60;

macro_rules! select_offers {
    () => {
        "SELECT id, seen, hidden, external_id, title, company, location, distance_km, \
         contract_type, remote_policy, salary, site, site_key, source, url, offer_text, \
         posted_on, exact \
         FROM job_offers WHERE user_id = $1"
    };
}

/// Dernière recherche de la personne, si elle a déjà cherché.
pub async fn get(pool: &PgPool, user_id: Uuid) -> CoreResult<Option<LastSearch>> {
    Ok(sqlx::query_as(
        "SELECT query, place, town_code, radius_km, contract_type, posted_within_days, sites, \
         truncated, searched_at \
         FROM job_searches WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?)
}

/// Offres à montrer : les exactes d'abord, les plus récentes en tête.
pub async fn list_visible(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<StoredOffer>> {
    Ok(sqlx::query_as(concat!(
        select_offers!(),
        " AND NOT hidden ORDER BY exact DESC, posted_on DESC NULLS LAST, title, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Une offre de la personne, même écartée. `404` si elle n'existe plus.
pub async fn find(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<StoredOffer> {
    sqlx::query_as(concat!(select_offers!(), " AND id = $2"))
        .bind(user_id)
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(CoreError::NotFound)
}

/// Nombre d'offres exactes arrivées depuis la dernière visite de la page.
pub async fn count_new(pool: &PgPool, user_id: Uuid) -> CoreResult<i64> {
    Ok(sqlx::query_scalar(
        "SELECT count(*) FROM job_offers \
         WHERE user_id = $1 AND exact AND NOT seen AND NOT hidden",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?)
}

/// La personne a ouvert la page : plus rien n'est nouveau.
pub async fn mark_seen(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("UPDATE job_offers SET seen = true WHERE user_id = $1 AND NOT seen")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Écarte une offre, ou la reprend.
pub async fn set_hidden(pool: &PgPool, user_id: Uuid, id: Uuid, hidden: bool) -> CoreResult<()> {
    let changed = sqlx::query("UPDATE job_offers SET hidden = $3 WHERE user_id = $1 AND id = $2")
        .bind(user_id)
        .bind(id)
        .bind(hidden)
        .execute(pool)
        .await?;
    if changed.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Garde le résultat d'une recherche à la place du précédent.
///
/// `watched` : la personne regarde le résultat, rien n'y est donc « nouveau ».
/// Une offre déjà connue garde son identifiant.
pub async fn save(
    pool: &PgPool,
    user_id: Uuid,
    criteria: &JobCriteria,
    found: Found,
    watched: bool,
) -> CoreResult<()> {
    let mut tx = pool.begin().await?;
    // Cette ligne reste verrouillée jusqu'à la fin : deux recherches lancées
    // ensemble s'enregistrent l'une après l'autre.
    sqlx::query(
        "INSERT INTO job_searches \
         (user_id, query, place, town_code, radius_km, contract_type, posted_within_days, sites, \
          truncated) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         ON CONFLICT (user_id) DO UPDATE SET query = EXCLUDED.query, place = EXCLUDED.place, \
         town_code = EXCLUDED.town_code, radius_km = EXCLUDED.radius_km, \
         contract_type = EXCLUDED.contract_type, \
         posted_within_days = EXCLUDED.posted_within_days, sites = EXCLUDED.sites, \
         truncated = EXCLUDED.truncated, searched_at = now()",
    )
    .bind(user_id)
    .bind(&criteria.query)
    .bind(&criteria.place)
    .bind(&criteria.town_code)
    .bind(criteria.radius_km)
    .bind(criteria.contract_type)
    .bind(criteria.posted_within_days)
    .bind(&criteria.sites)
    .bind(found.truncated)
    .execute(&mut *tx)
    .await?;

    let known: Vec<StoredOffer> = sqlx::query_as(select_offers!())
        .bind(user_id)
        .fetch_all(&mut *tx)
        .await?;
    let kept = compare_with_known(found.offers, &known);

    let ids: Vec<&str> = kept.iter().map(|(o, _)| o.external_id.as_str()).collect();
    // Une partie du service n'a pas répondu : les offres de la même recherche restent.
    if !found.partial || watched {
        sqlx::query(
            "DELETE FROM job_offers WHERE user_id = $1 AND external_id <> ALL($2) \
             AND (NOT hidden OR found_at < now() - make_interval(days => $3))",
        )
        .bind(user_id)
        .bind(ids)
        .bind(HIDDEN_DAYS)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("UPDATE job_offers SET offer_text = '' WHERE user_id = $1 AND hidden")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    for (offer, seen) in &kept {
        sqlx::query(
            "INSERT INTO job_offers (id, user_id, external_id, title, company, location, \
             distance_km, contract_type, remote_policy, salary, site, site_key, source, url, \
             offer_text, posted_on, exact, seen) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, \
             $18) \
             ON CONFLICT (user_id, external_id) DO UPDATE SET title = EXCLUDED.title, \
             company = EXCLUDED.company, location = EXCLUDED.location, \
             distance_km = EXCLUDED.distance_km, \
             contract_type = EXCLUDED.contract_type, remote_policy = EXCLUDED.remote_policy, \
             salary = EXCLUDED.salary, site = EXCLUDED.site, site_key = EXCLUDED.site_key, \
             source = EXCLUDED.source, \
             url = EXCLUDED.url, offer_text = EXCLUDED.offer_text, \
             posted_on = EXCLUDED.posted_on, exact = EXCLUDED.exact, seen = EXCLUDED.seen",
        )
        .bind(Uuid::new_v4())
        .bind(user_id)
        .bind(&offer.external_id)
        .bind(&offer.title)
        .bind(&offer.company)
        .bind(&offer.location)
        .bind(offer.distance_km)
        .bind(offer.contract_type)
        .bind(offer.remote_policy)
        .bind(&offer.salary)
        .bind(&offer.site)
        .bind(offer.site_key)
        .bind(offer.source)
        .bind(&offer.url)
        .bind(&offer.text)
        .bind(offer.posted_on)
        .bind(offer.exact)
        .bind(watched || *seen)
        .execute(&mut *tx)
        .await?;
    }
    Ok(tx.commit().await?)
}
