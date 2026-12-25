//! Table `real_interviews` : entretiens réels déclarés, filtrés par `user_id`.

use chrono::NaiveDate;
use sqlx::{PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::domain::interview::{RealInterview, RealInterviewFields, RealInterviewQuery};
use crate::domain::{Page, Pagination};
use crate::error::{CoreError, CoreResult};
use crate::repo::storage::AccountWrite;

macro_rules! real_interview_columns {
    () => {
        "id, application_id, company, date, round_number, kind, questions_asked, went_well, \
         went_badly, feeling, outcome, created_at, updated_at"
    };
}

fn push_filters(builder: &mut QueryBuilder<Postgres>, user_id: Uuid, query: &RealInterviewQuery) {
    builder.push(" WHERE user_id = ").push_bind(user_id);
    if let Some(application_id) = query.application_id {
        builder
            .push(" AND application_id = ")
            .push_bind(application_id);
    }
}

/// Liste triée par date décroissante (`GET /api/real-interviews`).
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    query: &RealInterviewQuery,
) -> CoreResult<Page<RealInterview>> {
    let page = Pagination::new(query.limit, query.offset);

    let mut count = QueryBuilder::new("SELECT count(*) FROM real_interviews");
    push_filters(&mut count, user_id, query);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;

    let mut select = QueryBuilder::new(concat!(
        "SELECT ",
        real_interview_columns!(),
        " FROM real_interviews"
    ));
    push_filters(&mut select, user_id, query);
    select
        .push(" ORDER BY date DESC, round_number DESC, id LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let items = select
        .build_query_as::<RealInterview>()
        .fetch_all(pool)
        .await?;
    Ok(Page { items, total })
}

/// Entretiens réels d'une candidature, dans l'ordre chronologique (contexte IA).
pub async fn list_for_application(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
) -> CoreResult<Vec<RealInterview>> {
    Ok(sqlx::query_as::<_, RealInterview>(concat!(
        "SELECT ",
        real_interview_columns!(),
        " FROM real_interviews WHERE user_id = $1 AND application_id = $2 \
         ORDER BY date ASC, round_number ASC"
    ))
    .bind(user_id)
    .bind(application_id)
    .fetch_all(pool)
    .await?)
}

/// Tour à préparer pour une candidature : celui du prochain entretien prévu,
/// aujourd'hui ou plus tard ; sinon celui qui suit le dernier déclaré ; sinon le
/// premier.
pub async fn round_to_prepare(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
    today: NaiveDate,
) -> CoreResult<i32> {
    Ok(sqlx::query_scalar(
        "WITH declared AS (SELECT round_number, date, outcome FROM real_interviews \
             WHERE user_id = $1 AND application_id = $2) \
         SELECT coalesce( \
             (SELECT round_number FROM declared WHERE outcome = 'pending' AND date >= $3 \
              ORDER BY date, round_number LIMIT 1), \
             (SELECT max(round_number) + 1 FROM declared), \
             1)",
    )
    .bind(user_id)
    .bind(application_id)
    .bind(today)
    .fetch_one(pool)
    .await?)
}

/// Prochains entretiens (date du jour ou future), au plus `limit`.
pub async fn upcoming(
    pool: &PgPool,
    user_id: Uuid,
    today: NaiveDate,
    limit: i64,
) -> CoreResult<Vec<RealInterview>> {
    Ok(sqlx::query_as::<_, RealInterview>(concat!(
        "SELECT ",
        real_interview_columns!(),
        " FROM real_interviews WHERE user_id = $1 AND date >= $2 \
         ORDER BY date ASC, round_number ASC LIMIT $3"
    ))
    .bind(user_id)
    .bind(today)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Un entretien réel de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<RealInterview> {
    sqlx::query_as::<_, RealInterview>(concat!(
        "SELECT ",
        real_interview_columns!(),
        " FROM real_interviews WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Crée un entretien réel (`company` déjà résolue).
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    company: &str,
    fields: &RealInterviewFields,
) -> CoreResult<RealInterview> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let interview = sqlx::query_as::<_, RealInterview>(concat!(
        "INSERT INTO real_interviews (id, user_id, application_id, company, date, round_number, \
         kind, questions_asked, went_well, went_badly, feeling, outcome) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ",
        real_interview_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(fields.application_id)
    .bind(company)
    .bind(fields.date)
    .bind(fields.round_number)
    .bind(fields.kind)
    .bind(&fields.questions_asked)
    .bind(&fields.went_well)
    .bind(&fields.went_badly)
    .bind(fields.feeling)
    .bind(fields.outcome)
    .fetch_one(&mut *write.tx)
    .await?;
    write.commit().await?;
    Ok(interview)
}

/// Enregistre tous les champs modifiables (après un PATCH appliqué en mémoire).
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    company: &str,
    fields: &RealInterviewFields,
) -> CoreResult<RealInterview> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let interview = sqlx::query_as::<_, RealInterview>(concat!(
        "UPDATE real_interviews SET application_id = $3, company = $4, date = $5, \
         round_number = $6, kind = $7, questions_asked = $8, went_well = $9, went_badly = $10, \
         feeling = $11, outcome = $12, updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        real_interview_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(fields.application_id)
    .bind(company)
    .bind(fields.date)
    .bind(fields.round_number)
    .bind(fields.kind)
    .bind(&fields.questions_asked)
    .bind(&fields.went_well)
    .bind(&fields.went_badly)
    .bind(fields.feeling)
    .bind(fields.outcome)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(interview)
}

/// Supprime un entretien réel.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM real_interviews WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Tous les entretiens réels (export RGPD).
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<RealInterview>> {
    Ok(sqlx::query_as::<_, RealInterview>(concat!(
        "SELECT ",
        real_interview_columns!(),
        " FROM real_interviews WHERE user_id = $1 ORDER BY date, round_number, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
