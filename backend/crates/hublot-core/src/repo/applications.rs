//! Table `applications` : candidatures, toujours filtrées par `user_id`.
//!
//! Trois colonnes sont calculées par PostgreSQL (migration 0008) pour que les
//! filtres restent rapides sur des milliers d'annonces : `search_text` (textes
//! en minuscules, sans accent), `score` et `offer_skills` (compétences
//! demandées, `{ "kubernetes": "Kubernetes" }`).

use std::fmt::Display;

use sqlx::postgres::PgRow;
use sqlx::{FromRow, PgPool, Postgres, QueryBuilder};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::domain::application::{
    Application, ApplicationFields, ApplicationRow, ApplicationSummary, MatchAnalysis,
};
use crate::domain::application_filter::{
    ApplicationFacets, ApplicationFilter, ApplicationSort, FacetCount, FollowUpFilter,
};
use crate::domain::search_review::SentApplication;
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

macro_rules! summary_columns {
    () => {
        "id, company, job_title, contract_type, source, location, remote_policy, salary, status, \
         applied_at, follow_up_at, score, offer_text IS NOT NULL AS has_offer_text, \
         analysis_todo, created_at, updated_at"
    };
}
pub(crate) use summary_columns;

/// Condition d'un filtre à plusieurs valeurs (toujours vraie s'il est vide).
/// `none` désigne une valeur absente.
fn push_choices<T: Display>(sql: &mut QueryBuilder<Postgres>, column: &str, choices: &[T]) {
    if choices.is_empty() {
        sql.push("true");
        return;
    }
    let values: Vec<String> = choices.iter().map(T::to_string).collect();
    sql.push("coalesce(")
        .push(column)
        .push(", 'none') = ANY(")
        .push_bind(values)
        .push(")");
}

/// Condition sur les compétences demandées : au moins une de celles choisies.
fn push_skills(sql: &mut QueryBuilder<Postgres>, skills: &[String]) {
    if skills.is_empty() {
        sql.push("true");
    } else {
        sql.push("offer_skills ?| ").push_bind(skills.to_vec());
    }
}

/// Filtres qui n'ont pas de facette : compatibilité, dates, relance, analyse et
/// recherche.
fn push_other_filters(sql: &mut QueryBuilder<Postgres>, filter: &ApplicationFilter) {
    if let Some(min_score) = filter.min_score {
        sql.push(" AND score >= ").push_bind(min_score);
    }
    if let Some(from) = filter.applied_from {
        sql.push(" AND applied_at >= ").push_bind(from);
    }
    if let Some(to) = filter.applied_to {
        sql.push(" AND applied_at <= ").push_bind(to);
    }
    match filter.follow_up {
        // Comme les relances du tableau de bord (`follow_ups_due`).
        Some(FollowUpFilter::Due) => {
            sql.push(" AND status = 'applied' AND follow_up_at <= ")
                .push_bind(OffsetDateTime::now_utc().date());
        }
        Some(FollowUpFilter::Planned) => {
            sql.push(" AND follow_up_at IS NOT NULL");
        }
        Some(FollowUpFilter::Unset) => {
            sql.push(" AND follow_up_at IS NULL");
        }
        None => {}
    }
    if let Some(todo) = filter.analysis_todo {
        sql.push(" AND analysis_todo = ").push_bind(todo);
    }
    for word in &filter.q {
        // Le mot est préparé comme `search_text`. La sous-requête ne le fait
        // qu'une fois, et pas à chaque candidature.
        sql.push(" AND search_text LIKE (SELECT searchable_text(")
            .push_bind(like_pattern(word))
            .push("))");
    }
}

/// Candidatures d'une personne qui respectent tous les filtres.
fn push_matching(sql: &mut QueryBuilder<Postgres>, user_id: Uuid, filter: &ApplicationFilter) {
    sql.push(" FROM applications WHERE user_id = ")
        .push_bind(user_id)
        .push(" AND ");
    push_choices(sql, "status", &filter.status);
    sql.push(" AND ");
    push_choices(sql, "contract_type", &filter.contract_type);
    sql.push(" AND ");
    push_choices(sql, "source", &filter.source);
    sql.push(" AND ");
    push_choices(sql, "remote_policy", &filter.remote_policy);
    sql.push(" AND ");
    push_skills(sql, &filter.skill);
    push_other_filters(sql, filter);
}

fn order_by(sort: ApplicationSort) -> &'static str {
    match sort {
        ApplicationSort::UpdatedDesc => " ORDER BY updated_at DESC, id",
        ApplicationSort::CreatedDesc => " ORDER BY created_at DESC, id",
        ApplicationSort::AppliedDesc => " ORDER BY applied_at DESC NULLS LAST, updated_at DESC, id",
        ApplicationSort::FollowUpAsc => {
            " ORDER BY follow_up_at ASC NULLS LAST, updated_at DESC, id"
        }
        ApplicationSort::ScoreDesc => " ORDER BY score DESC NULLS LAST, updated_at DESC, id",
        // « Élan » se range avec les E, quelle que soit la langue de la base.
        ApplicationSort::CompanyAsc => " ORDER BY lower(unaccent(company)), updated_at DESC, id",
    }
}

/// Ligne d'une page, avec le nombre total de candidatures trouvées.
#[derive(FromRow)]
struct Counted<T> {
    #[sqlx(flatten)]
    item: T,
    total: i64,
}

/// Lit une page de candidatures avec les colonnes demandées. Le total est
/// compté au passage : une recherche ne parcourt les annonces qu'une fois.
async fn fetch_page<T>(
    pool: &PgPool,
    user_id: Uuid,
    columns: &str,
    filter: &ApplicationFilter,
    page: Pagination,
) -> CoreResult<Page<T>>
where
    T: for<'r> FromRow<'r, PgRow> + Send + Unpin,
{
    let mut select = QueryBuilder::new("SELECT ");
    select.push(columns).push(", count(*) OVER () AS total");
    push_matching(&mut select, user_id, filter);
    select
        .push(order_by(filter.sort.unwrap_or_default()))
        .push(" LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let rows: Vec<Counted<T>> = select.build_query_as().fetch_all(pool).await?;

    let total = match rows.first() {
        Some(row) => row.total,
        // Page demandée après la fin : aucune ligne ne porte le total.
        None if page.offset > 0 => {
            let mut count = QueryBuilder::new("SELECT count(*)");
            push_matching(&mut count, user_id, filter);
            count.build_query_scalar().fetch_one(pool).await?
        }
        None => 0,
    };
    Ok(Page {
        items: rows.into_iter().map(|row| row.item).collect(),
        total,
    })
}

/// Liste filtrée, triée et paginée (`GET /api/applications`).
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    filter: &ApplicationFilter,
    page: Pagination,
) -> CoreResult<Page<Application>> {
    fetch_page(pool, user_id, application_columns!(), filter, page).await
}

/// La même liste, sans les textes longs (`view=summary`).
pub async fn list_summaries(
    pool: &PgPool,
    user_id: Uuid,
    filter: &ApplicationFilter,
    page: Pagination,
) -> CoreResult<Page<ApplicationSummary>> {
    fetch_page(pool, user_id, summary_columns!(), filter, page).await
}

/// Nombre de candidatures derrière chaque choix (`GET /api/applications/facets`).
///
/// Une facette applique tous les filtres sauf le sien : chaque candidature est
/// lue une seule fois, avec la liste des filtres qu'elle respecte (`*_ok`).
pub async fn facets(
    pool: &PgPool,
    user_id: Uuid,
    filter: &ApplicationFilter,
) -> CoreResult<ApplicationFacets> {
    let mut sql = QueryBuilder::new(
        "WITH matching AS MATERIALIZED (SELECT status, \
         coalesce(contract_type, 'none') AS contract_type, \
         coalesce(source, 'none') AS source, \
         coalesce(remote_policy, 'none') AS remote_policy, offer_skills, ",
    );
    push_choices(&mut sql, "status", &filter.status);
    sql.push(" AS status_ok, ");
    push_choices(&mut sql, "contract_type", &filter.contract_type);
    sql.push(" AS contract_ok, ");
    push_choices(&mut sql, "source", &filter.source);
    sql.push(" AS source_ok, ");
    push_choices(&mut sql, "remote_policy", &filter.remote_policy);
    sql.push(" AS remote_ok, ");
    push_skills(&mut sql, &filter.skill);
    sql.push(" AS skill_ok FROM applications WHERE user_id = ")
        .push_bind(user_id);
    push_other_filters(&mut sql, filter);
    sql.push(
        ") SELECT 'status' AS facet, status AS key, '' AS name, count(*) AS count FROM matching \
         WHERE contract_ok AND source_ok AND remote_ok AND skill_ok GROUP BY status \
         UNION ALL SELECT 'contract_type', contract_type, '', count(*) FROM matching \
         WHERE status_ok AND source_ok AND remote_ok AND skill_ok GROUP BY contract_type \
         UNION ALL SELECT 'source', source, '', count(*) FROM matching \
         WHERE status_ok AND contract_ok AND remote_ok AND skill_ok GROUP BY source \
         UNION ALL SELECT 'remote_policy', remote_policy, '', count(*) FROM matching \
         WHERE status_ok AND contract_ok AND source_ok AND skill_ok GROUP BY remote_policy \
         UNION ALL SELECT 'skill', key, value, count(*) \
         FROM matching, jsonb_each_text(offer_skills) \
         WHERE status_ok AND contract_ok AND source_ok AND remote_ok GROUP BY key, value \
         ORDER BY facet, key, count DESC, name",
    );
    let rows: Vec<FacetCount> = sql.build_query_as().fetch_all(pool).await?;
    Ok(ApplicationFacets::from_counts(rows, &filter.skill))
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
    today: Date,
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

/// Candidatures envoyées, réduites à ce que lit le bilan de la recherche.
pub async fn list_sent(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<SentApplication>> {
    Ok(sqlx::query_as(
        "SELECT status, source, contract_type, score, \
         EXISTS (SELECT 1 FROM real_interviews r \
             WHERE r.user_id = $1 AND r.application_id = applications.id) AS real_interview \
         FROM applications WHERE user_id = $1 AND status <> 'wishlist'",
    )
    .bind(user_id)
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

/// Toutes les candidatures, sans leurs textes longs (export Excel) : les
/// dernières envoyées d'abord, celles qui ne le sont pas encore à la fin.
pub async fn list_rows(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<ApplicationRow>> {
    Ok(sqlx::query_as::<_, ApplicationRow>(concat!(
        "SELECT ",
        summary_columns!(),
        ", offer_url FROM applications WHERE user_id = $1 \
         ORDER BY applied_at DESC NULLS LAST, created_at DESC, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
