//! Ce qu'il faut lire pour choisir les priorités du jour. Les règles sont dans
//! `domain::priority` : ces requêtes écartent seulement ce qui ne sert à aucune.

use chrono::{Duration, NaiveDate};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::priority::{ApplicationFacts, InterviewFacts, PrioritySources, THANKS_DAYS};
use crate::error::CoreResult;
use crate::repo;

/// Données de la personne qui servent aux règles. Les offres d'emploi ne comptent
/// que si la recherche est ouverte à son compte.
pub async fn sources(
    pool: &PgPool,
    user_id: Uuid,
    today: NaiveDate,
    job_search_open: bool,
) -> CoreResult<PrioritySources> {
    let profile = repo::profiles::get(pool, user_id).await?;
    let oldest = today - Duration::days(THANKS_DAYS);
    Ok(PrioritySources {
        interviews: pending_interviews(pool, user_id, oldest).await?,
        applications: applications_to_act_on(pool, user_id).await?,
        skills: repo::skills::overview(pool, user_id).await?.items,
        situation: profile.situation,
        has_profile_skills: !profile.skills.is_empty(),
        new_offers: if job_search_open {
            repo::job_search::count_new(pool, user_id).await?
        } else {
            0
        },
    })
}

/// Entretiens qui attendent leur réponse, depuis `oldest`, dans l'ordre des
/// dates. La simulation doit viser la même candidature, si l'entretien en a une.
async fn pending_interviews(
    pool: &PgPool,
    user_id: Uuid,
    oldest: NaiveDate,
) -> CoreResult<Vec<InterviewFacts>> {
    Ok(sqlx::query_as(
        "SELECT r.id, r.company, r.kind, r.round_number, r.date, \
         CASE WHEN a.id IS NOT NULL THEN jsonb_build_object( \
             'id', a.id, 'company', a.company, 'job_title', a.job_title) END AS application, \
         EXISTS (SELECT 1 FROM mock_interviews m \
             WHERE m.user_id = $1 AND m.status = 'completed' AND m.ended_at >= r.created_at \
             AND (r.application_id IS NULL OR m.application_id = r.application_id)) AS practiced, \
         (SELECT max(t.created_at) FROM application_messages t \
             WHERE t.user_id = $1 AND t.application_id = r.application_id \
             AND t.kind = 'thank_you') AS thanked_at \
         FROM real_interviews r LEFT JOIN applications a \
             ON a.id = r.application_id AND a.user_id = $1 \
         WHERE r.user_id = $1 AND r.date >= $2 AND r.outcome = 'pending' \
         AND a.status IS DISTINCT FROM 'rejected' \
         ORDER BY r.date, r.round_number, r.id",
    )
    .bind(user_id)
    .bind(oldest)
    .fetch_all(pool)
    .await?)
}

/// Candidatures envoyées qui ont une date de relance, et candidatures à envoyer
/// dont l'annonce a été analysée.
async fn applications_to_act_on(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<ApplicationFacts>> {
    Ok(sqlx::query_as(
        "SELECT id, company, job_title, status, follow_up_at, score, created_at, \
         (SELECT max(m.created_at) FROM application_messages m \
             WHERE m.user_id = $1 AND m.application_id = applications.id \
             AND m.kind = 'follow_up') AS followed_up_at \
         FROM applications WHERE user_id = $1 \
         AND ((status = 'applied' AND follow_up_at IS NOT NULL) \
             OR (status = 'wishlist' AND score IS NOT NULL)) \
         ORDER BY created_at, id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
