//! Tables `mock_interviews` et `mock_interview_turns` : simulations orales.
//!
//! Les tours n'ont pas de colonne `user_id` : on y accède toujours après
//! avoir chargé la simulation avec son `user_id` (isolation garantie).

use sqlx::types::Json;
use sqlx::{PgExecutor, PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::domain::interview::{
    Evaluation, Interviewer, MockInterview, MockInterviewQuery, ProgressPoint, Turn,
};
use crate::domain::{
    AnswerMode, CriterionKey, Language, MockDifficulty, MockKind, Page, Pagination,
};
use crate::error::{CoreError, CoreResult};

macro_rules! mock_columns {
    () => {
        "id, application_id, kind, difficulty, question_count, language, target_round, \
         interviewer, status, current_index, overall_score, focus_skills, started_at, ended_at"
    };
}

macro_rules! turn_columns {
    () => {
        "turn_index, question_text, answer_transcript, answer_mode, answer_duration_ms"
    };
}

/// Paramètres d'une nouvelle simulation.
#[derive(Debug, Clone)]
pub struct NewMock<'a> {
    pub application_id: Option<Uuid>,
    pub kind: MockKind,
    pub difficulty: MockDifficulty,
    pub question_count: i32,
    pub language: Language,
    pub target_round: i32,
    pub interviewer: &'a Interviewer,
    pub focus_skills: &'a [String],
}

/// Crée une simulation (statut `in_progress`, question courante 0).
pub async fn create(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    mock: &NewMock<'_>,
) -> CoreResult<MockInterview> {
    Ok(sqlx::query_as::<_, MockInterview>(concat!(
        "INSERT INTO mock_interviews (id, user_id, application_id, kind, difficulty, \
         question_count, language, target_round, interviewer, focus_skills) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ",
        mock_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(mock.application_id)
    .bind(mock.kind)
    .bind(mock.difficulty)
    .bind(mock.question_count)
    .bind(mock.language)
    .bind(mock.target_round)
    .bind(Json(mock.interviewer))
    .bind(mock.focus_skills)
    .fetch_one(executor)
    .await?)
}

/// Une simulation de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<MockInterview> {
    sqlx::query_as::<_, MockInterview>(concat!(
        "SELECT ",
        mock_columns!(),
        " FROM mock_interviews WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Liste des simulations, les plus récentes d'abord (`?status=`).
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    query: &MockInterviewQuery,
) -> CoreResult<Page<MockInterview>> {
    let page = Pagination::new(query.limit, query.offset);
    let push_filters = |builder: &mut QueryBuilder<Postgres>| {
        builder.push(" WHERE user_id = ").push_bind(user_id);
        if let Some(status) = query.status {
            builder.push(" AND status = ").push_bind(status);
        }
    };

    let mut count = QueryBuilder::new("SELECT count(*) FROM mock_interviews");
    push_filters(&mut count);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;

    let mut select =
        QueryBuilder::new(concat!("SELECT ", mock_columns!(), " FROM mock_interviews"));
    push_filters(&mut select);
    select
        .push(" ORDER BY started_at DESC, id LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let items = select
        .build_query_as::<MockInterview>()
        .fetch_all(pool)
        .await?;
    Ok(Page { items, total })
}

/// Dernière simulation commencée (tableau de bord).
pub async fn latest(pool: &PgPool, user_id: Uuid) -> CoreResult<Option<MockInterview>> {
    Ok(sqlx::query_as::<_, MockInterview>(concat!(
        "SELECT ",
        mock_columns!(),
        " FROM mock_interviews WHERE user_id = $1 ORDER BY started_at DESC, id LIMIT 1"
    ))
    .bind(user_id)
    .fetch_optional(pool)
    .await?)
}

/// Tous les tours d'une simulation, dans l'ordre.
pub async fn turns(executor: impl PgExecutor<'_>, interview_id: Uuid) -> CoreResult<Vec<Turn>> {
    Ok(sqlx::query_as::<_, Turn>(concat!(
        "SELECT ",
        turn_columns!(),
        " FROM mock_interview_turns WHERE interview_id = $1 ORDER BY turn_index"
    ))
    .bind(interview_id)
    .fetch_all(executor)
    .await?)
}

/// Ajoute une question posée par le recruteur IA.
pub async fn insert_turn(
    executor: impl PgExecutor<'_>,
    interview_id: Uuid,
    index: i32,
    question: &str,
) -> CoreResult<Turn> {
    Ok(sqlx::query_as::<_, Turn>(concat!(
        "INSERT INTO mock_interview_turns (interview_id, turn_index, question_text) \
         VALUES ($1, $2, $3) RETURNING ",
        turn_columns!()
    ))
    .bind(interview_id)
    .bind(index)
    .bind(question)
    .fetch_one(executor)
    .await?)
}

/// Réponse transcrite à enregistrer (l'audio n'est jamais stocké).
#[derive(Debug, Clone)]
pub struct RecordedAnswer<'a> {
    pub transcript: &'a str,
    pub mode: AnswerMode,
    pub duration_ms: Option<i32>,
    pub interviewer_note: Option<&'a str>,
}

/// Enregistre la réponse d'un tour encore sans réponse ; `None` si le tour
/// a déjà reçu une réponse (requêtes simultanées).
pub async fn record_answer(
    executor: impl PgExecutor<'_>,
    interview_id: Uuid,
    index: i32,
    answer: &RecordedAnswer<'_>,
) -> CoreResult<Option<Turn>> {
    Ok(sqlx::query_as::<_, Turn>(concat!(
        "UPDATE mock_interview_turns SET answer_transcript = $3, answer_mode = $4, \
         answer_duration_ms = $5, interviewer_note = $6, answered_at = now() \
         WHERE interview_id = $1 AND turn_index = $2 AND answer_transcript IS NULL RETURNING ",
        turn_columns!()
    ))
    .bind(interview_id)
    .bind(index)
    .bind(answer.transcript)
    .bind(answer.mode)
    .bind(answer.duration_ms)
    .bind(answer.interviewer_note)
    .fetch_optional(executor)
    .await?)
}

/// Passe à la question suivante, seulement si l'index courant est celui
/// attendu et que la simulation est en cours. Renvoie `false` sinon.
pub async fn advance(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    id: Uuid,
    expected_index: i32,
) -> CoreResult<bool> {
    let result = sqlx::query(
        "UPDATE mock_interviews SET current_index = current_index + 1 \
         WHERE id = $1 AND user_id = $2 AND status = 'in_progress' AND current_index = $3",
    )
    .bind(id)
    .bind(user_id)
    .bind(expected_index)
    .execute(executor)
    .await?;
    Ok(result.rows_affected() == 1)
}

/// Supprime les questions restées sans réponse (fin anticipée).
pub async fn delete_unanswered_turns(
    executor: impl PgExecutor<'_>,
    interview_id: Uuid,
) -> CoreResult<()> {
    sqlx::query(
        "DELETE FROM mock_interview_turns WHERE interview_id = $1 AND answer_transcript IS NULL",
    )
    .bind(interview_id)
    .execute(executor)
    .await?;
    Ok(())
}

/// Termine la simulation avec son évaluation.
pub async fn complete(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    id: Uuid,
    evaluation: &Evaluation,
) -> CoreResult<MockInterview> {
    sqlx::query_as::<_, MockInterview>(concat!(
        "UPDATE mock_interviews SET status = 'completed', overall_score = $3, evaluation = $4, \
         ended_at = now() WHERE id = $1 AND user_id = $2 AND status = 'in_progress' RETURNING ",
        mock_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(evaluation.overall_score)
    .bind(Json(evaluation))
    .fetch_optional(executor)
    .await?
    .ok_or(CoreError::InterviewFinished)
}

/// Abandonne une simulation arrêtée sans aucune réponse.
pub async fn abandon(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    id: Uuid,
) -> CoreResult<MockInterview> {
    sqlx::query_as::<_, MockInterview>(concat!(
        "UPDATE mock_interviews SET status = 'abandoned', ended_at = now() \
         WHERE id = $1 AND user_id = $2 AND status = 'in_progress' RETURNING ",
        mock_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(executor)
    .await?
    .ok_or(CoreError::InterviewFinished)
}

/// Évaluation enregistrée d'une simulation (si elle existe).
pub async fn evaluation(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<Option<Evaluation>> {
    Ok(sqlx::query_scalar::<_, Option<Json<Evaluation>>>(
        "SELECT evaluation FROM mock_interviews WHERE id = $1 AND user_id = $2",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .flatten()
    .map(|json| json.0))
}

/// Supprime une simulation (et ses tours, en cascade).
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM mock_interviews WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Axes d'amélioration des `last` dernières évaluations (sans doublon).
pub async fn recent_improvements(
    pool: &PgPool,
    user_id: Uuid,
    last: i64,
) -> CoreResult<Vec<String>> {
    let rows = sqlx::query_scalar::<_, Json<Vec<String>>>(
        "SELECT coalesce(evaluation->'improvements', '[]'::jsonb) FROM mock_interviews \
         WHERE user_id = $1 AND status = 'completed' ORDER BY ended_at DESC LIMIT $2",
    )
    .bind(user_id)
    .bind(last)
    .fetch_all(pool)
    .await?;
    let mut areas: Vec<String> = Vec::new();
    for item in rows.into_iter().flat_map(|json| json.0) {
        if !areas.iter().any(|a| a.eq_ignore_ascii_case(&item)) {
            areas.push(item);
        }
    }
    areas.truncate(9);
    Ok(areas)
}

/// Simulations terminées, de la plus ancienne à la plus récente (progression).
pub async fn completed_points(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<ProgressPoint>> {
    Ok(sqlx::query_as::<_, ProgressPoint>(
        "SELECT id, kind, overall_score, ended_at FROM mock_interviews \
         WHERE user_id = $1 AND status = 'completed' AND overall_score IS NOT NULL \
         AND ended_at IS NOT NULL ORDER BY ended_at ASC, id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Moyenne de chaque critère sur les simulations terminées.
pub async fn criteria_averages(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<Vec<(CriterionKey, f64)>> {
    Ok(sqlx::query_as::<_, (CriterionKey, f64)>(
        "SELECT c->>'key', avg((c->>'score')::float8) \
         FROM mock_interviews m, jsonb_array_elements(m.evaluation->'criteria') AS c \
         WHERE m.user_id = $1 AND m.status = 'completed' GROUP BY c->>'key'",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Toutes les simulations (export RGPD), des plus anciennes aux plus récentes.
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<MockInterview>> {
    Ok(sqlx::query_as::<_, MockInterview>(concat!(
        "SELECT ",
        mock_columns!(),
        " FROM mock_interviews WHERE user_id = $1 ORDER BY started_at, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
