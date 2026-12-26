//! Recherche de candidatures semblables dans la table `applications`.

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::Page;
use crate::domain::application::ApplicationSummary;
use crate::domain::similar::{MAX_SIMILAR, OfferIdentity, SimilarQuery};
use crate::error::CoreResult;
use crate::repo::applications::summary_columns;

/// Candidature lue, avec l'adresse de son annonce pour la comparaison.
#[derive(sqlx::FromRow)]
struct Candidate {
    offer_url: Option<String>,
    #[sqlx(flatten)]
    summary: ApplicationSummary,
}

/// Candidatures qui semblent viser la même annonce, les plus récentes d'abord.
///
/// La comparaison se fait en Rust : accents, genre et forme juridique
/// s'écrivent mal en SQL, et une personne a au plus quelques centaines de
/// candidatures.
pub async fn find(
    pool: &PgPool,
    user_id: Uuid,
    query: &SimilarQuery,
) -> CoreResult<Page<ApplicationSummary>> {
    let wanted = OfferIdentity::new(&query.company, &query.job_title, &query.offer_url);
    let candidates: Vec<Candidate> = sqlx::query_as(concat!(
        "SELECT offer_url, ",
        summary_columns!(),
        " FROM applications WHERE user_id = $1 ORDER BY updated_at DESC, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    let items: Vec<ApplicationSummary> = candidates
        .into_iter()
        .filter(|Candidate { offer_url, summary }| {
            let offer_url = offer_url.as_deref().unwrap_or_default();
            wanted.matches(&OfferIdentity::new(
                &summary.company,
                &summary.job_title,
                offer_url,
            ))
        })
        .map(|candidate| candidate.summary)
        .take(MAX_SIMILAR)
        .collect();
    Ok(Page {
        total: items.len() as i64,
        items,
    })
}

/// Ce qui identifie chaque candidature, les plus récentes d'abord : pour
/// reconnaître une offre déjà suivie.
pub async fn identities(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<(Uuid, OfferIdentity)>> {
    let rows: Vec<(Uuid, String, String, Option<String>)> = sqlx::query_as(
        "SELECT id, company, job_title, offer_url FROM applications \
         WHERE user_id = $1 ORDER BY updated_at DESC, id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, company, title, url)| {
            let url = url.unwrap_or_default();
            (id, OfferIdentity::new(&company, &title, &url))
        })
        .collect())
}
