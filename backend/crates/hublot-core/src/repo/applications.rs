//! Table `applications` : candidatures, toujours filtrées par `user_id`.

use chrono::NaiveDate;
use sqlx::{PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::domain::application::{
    Application, ApplicationFields, ApplicationQuery, ApplicationSort, MatchAnalysis,
};
use crate::domain::{ApplicationStatus, Page, Pagination};
use crate::error::{CoreError, CoreResult};
use crate::repo::like_pattern;
use crate::repo::storage::AccountWrite;

macro_rules! application_columns {
    () => {
        "id, company, job_title, contract_type, source, offer_url, offer_text, location, \
         remote_policy, salary, status, applied_at, follow_up_at, notes, match_analysis, \
         analysis_todo, created_at, updated_at"
    };
}

/// Ajoute la clause WHERE commune à la liste et au comptage.
fn push_filters(builder: &mut QueryBuilder<Postgres>, user_id: Uuid, query: &ApplicationQuery) {
    builder.push(" WHERE user_id = ").push_bind(user_id);
    if let Some(status) = query.status {
        builder.push(" AND status = ").push_bind(status);
    }
    if let Some(contract_type) = query.contract_type {
        builder
            .push(" AND contract_type = ")
            .push_bind(contract_type);
    }
    if let Some(todo) = query.analysis_todo {
        builder.push(" AND analysis_todo = ").push_bind(todo);
    }
    if let Some(q) = &query.q {
        let pattern = like_pattern(q);
        builder
            .push(" AND (company ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR job_title ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR coalesce(location, '') ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR coalesce(notes, '') ILIKE ")
            .push_bind(pattern)
            .push(")");
    }
}

/// Liste filtrée, triée et paginée (`GET /api/applications`).
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    query: &ApplicationQuery,
) -> CoreResult<Page<Application>> {
    let page = Pagination::new(query.limit, query.offset);

    let mut count = QueryBuilder::new("SELECT count(*) FROM applications");
    push_filters(&mut count, user_id, query);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;

    let mut select = QueryBuilder::new(concat!(
        "SELECT ",
        application_columns!(),
        " FROM applications"
    ));
    push_filters(&mut select, user_id, query);
    select.push(match query.sort.unwrap_or_default() {
        ApplicationSort::UpdatedDesc => " ORDER BY updated_at DESC, id",
        ApplicationSort::CreatedDesc => " ORDER BY created_at DESC, id",
        ApplicationSort::FollowUpAsc => {
            " ORDER BY follow_up_at ASC NULLS LAST, updated_at DESC, id"
        }
    });
    select
        .push(" LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let items = select
        .build_query_as::<Application>()
        .fetch_all(pool)
        .await?;

    Ok(Page { items, total })
}

/// Une candidature de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<Application> {
    sqlx::query_as::<_, Application>(concat!(
        "SELECT ",
        application_columns!(),
        " FROM applications WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Vrai si la candidature existe et appartient à l'utilisateur.
pub async fn exists(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<bool> {
    Ok(sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM applications WHERE id = $1 AND user_id = $2)",
    )
    .bind(id)
    .bind(user_id)
    .fetch_one(pool)
    .await?)
}

/// Crée une candidature. Une annonce fournie reste à analyser.
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    fields: &ApplicationFields,
) -> CoreResult<Application> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let application = sqlx::query_as::<_, Application>(concat!(
        "INSERT INTO applications (id, user_id, company, job_title, contract_type, source, \
         offer_url, offer_text, location, remote_policy, salary, status, applied_at, \
         follow_up_at, notes, analysis_todo) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, \
         $8 IS NOT NULL) RETURNING ",
        application_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&fields.company)
    .bind(&fields.job_title)
    .bind(fields.contract_type)
    .bind(fields.source)
    .bind(&fields.offer_url)
    .bind(&fields.offer_text)
    .bind(&fields.location)
    .bind(fields.remote_policy)
    .bind(&fields.salary)
    .bind(fields.status)
    .bind(fields.applied_at)
    .bind(fields.follow_up_at)
    .bind(&fields.notes)
    .fetch_one(&mut *write.tx)
    .await?;
    write.commit().await?;
    Ok(application)
}

/// Enregistre tous les champs modifiables (après un PATCH appliqué en mémoire).
/// Une annonce modifiée est à analyser de nouveau.
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    fields: &ApplicationFields,
) -> CoreResult<Application> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let application = sqlx::query_as::<_, Application>(concat!(
        "UPDATE applications SET company = $3, job_title = $4, contract_type = $5, source = $6, \
         offer_url = $7, offer_text = $8, location = $9, remote_policy = $10, salary = $11, \
         status = $12, applied_at = $13, follow_up_at = $14, notes = $15, \
         analysis_todo = ($8 IS NOT NULL AND (analysis_todo OR offer_text IS DISTINCT FROM $8)), \
         updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        application_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(&fields.company)
    .bind(&fields.job_title)
    .bind(fields.contract_type)
    .bind(fields.source)
    .bind(&fields.offer_url)
    .bind(&fields.offer_text)
    .bind(&fields.location)
    .bind(fields.remote_policy)
    .bind(&fields.salary)
    .bind(fields.status)
    .bind(fields.applied_at)
    .bind(fields.follow_up_at)
    .bind(&fields.notes)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(application)
}

/// Enregistre le résultat de l'analyse IA de `analyzed_offer`.
///
/// Si l'annonce a changé pendant l'analyse, elle reste à analyser.
/// `updated_at` ne bouge pas : la personne n'a rien modifié, et une analyse
/// lancée toute seule ne doit pas remonter la candidature dans sa liste.
pub async fn set_match_analysis(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    analyzed_offer: Option<&str>,
    analysis: &MatchAnalysis,
) -> CoreResult<Application> {
    sqlx::query_as::<_, Application>(concat!(
        "UPDATE applications SET match_analysis = $3, \
         analysis_todo = (offer_text IS NOT NULL AND offer_text IS DISTINCT FROM $4) \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        application_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(sqlx::types::Json(analysis))
    .bind(analyzed_offer)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Supprime une candidature : les notes et entretiens liés passent à
/// `application_id = NULL` (clé étrangère `ON DELETE SET NULL`).
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM applications WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Nombre de candidatures par statut (tableau de bord).
pub async fn count_by_status(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<Vec<(ApplicationStatus, i64)>> {
    Ok(sqlx::query_as::<_, (ApplicationStatus, i64)>(
        "SELECT status, count(*) FROM applications WHERE user_id = $1 GROUP BY status",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Candidatures envoyées dont la relance est due (date passée ou du jour).
pub async fn follow_ups_due(
    pool: &PgPool,
    user_id: Uuid,
    today: NaiveDate,
) -> CoreResult<Vec<Application>> {
    Ok(sqlx::query_as::<_, Application>(concat!(
        "SELECT ",
        application_columns!(),
        " FROM applications WHERE user_id = $1 AND status = 'applied' \
         AND follow_up_at <= $2 ORDER BY follow_up_at ASC, id"
    ))
    .bind(user_id)
    .bind(today)
    .fetch_all(pool)
    .await?)
}

/// Toutes les candidatures (export RGPD), des plus anciennes aux plus récentes.
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Application>> {
    Ok(sqlx::query_as::<_, Application>(concat!(
        "SELECT ",
        application_columns!(),
        " FROM applications WHERE user_id = $1 ORDER BY created_at, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
