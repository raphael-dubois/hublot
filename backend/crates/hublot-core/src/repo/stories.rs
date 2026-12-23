//! Table `career_stories` : mémoire de carrière, toujours filtrée par `user_id`.

use sqlx::{PgExecutor, PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::domain::story::{CareerStory, StoryFields, StoryQuery};
use crate::domain::{Page, Pagination};
use crate::error::{CoreError, CoreResult};
use crate::repo::like_pattern;
use crate::repo::storage::AccountWrite;

macro_rules! story_columns {
    () => {
        "id, title, situation, task, action, result, skills, source_note_id, created_at, updated_at"
    };
}

fn push_filters(builder: &mut QueryBuilder<Postgres>, user_id: Uuid, query: &StoryQuery) {
    builder.push(" WHERE user_id = ").push_bind(user_id);
    if let Some(q) = &query.q {
        let pattern = like_pattern(q);
        builder
            .push(" AND (title || ' ' || situation || ' ' || task || ' ' || action || ' ' || result || ' ' || array_to_string(skills, ' ')) ILIKE ")
            .push_bind(pattern);
    }
}

/// Liste filtrée (`GET /api/stories?q=`), dernières modifiées d'abord.
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    query: &StoryQuery,
) -> CoreResult<Page<CareerStory>> {
    let page = Pagination::new(query.limit, query.offset);

    let mut count = QueryBuilder::new("SELECT count(*) FROM career_stories");
    push_filters(&mut count, user_id, query);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;

    let mut select =
        QueryBuilder::new(concat!("SELECT ", story_columns!(), " FROM career_stories"));
    push_filters(&mut select, user_id, query);
    select
        .push(" ORDER BY updated_at DESC, id LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let items = select
        .build_query_as::<CareerStory>()
        .fetch_all(pool)
        .await?;

    Ok(Page { items, total })
}

/// Toutes les histoires récentes (au plus `limit`), pour le contexte IA.
pub async fn list_recent(pool: &PgPool, user_id: Uuid, limit: i64) -> CoreResult<Vec<CareerStory>> {
    Ok(sqlx::query_as::<_, CareerStory>(concat!(
        "SELECT ",
        story_columns!(),
        " FROM career_stories WHERE user_id = $1 ORDER BY updated_at DESC, id LIMIT $2"
    ))
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Histoires récentes (au plus `limit`) que l'IA peut lire : celles dont la
/// note source est devenue privée en sont exclues. La mémoire de carrière, elle,
/// continue de les afficher (`list`, `list_recent`).
pub async fn list_recent_for_ai(
    pool: &PgPool,
    user_id: Uuid,
    limit: i64,
) -> CoreResult<Vec<CareerStory>> {
    Ok(sqlx::query_as::<_, CareerStory>(concat!(
        "SELECT ",
        story_columns!(),
        " FROM career_stories WHERE user_id = $1 \
         AND NOT EXISTS (SELECT 1 FROM notes \
         WHERE notes.id = career_stories.source_note_id AND notes.is_private) \
         ORDER BY updated_at DESC, id LIMIT $2"
    ))
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Une histoire de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<CareerStory> {
    sqlx::query_as::<_, CareerStory>(concat!(
        "SELECT ",
        story_columns!(),
        " FROM career_stories WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Crée une histoire, dans la transaction de l'appelant : saisie à la main ou
/// extraction depuis une note.
pub async fn create(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    fields: &StoryFields,
) -> CoreResult<CareerStory> {
    Ok(sqlx::query_as::<_, CareerStory>(concat!(
        "INSERT INTO career_stories (id, user_id, title, situation, task, action, result, skills, \
         source_note_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ",
        story_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&fields.title)
    .bind(&fields.situation)
    .bind(&fields.task)
    .bind(&fields.action)
    .bind(&fields.result)
    .bind(&fields.skills)
    .bind(fields.source_note_id)
    .fetch_one(executor)
    .await?)
}

/// Enregistre tous les champs modifiables (après un PATCH appliqué en mémoire).
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    fields: &StoryFields,
) -> CoreResult<CareerStory> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let story = sqlx::query_as::<_, CareerStory>(concat!(
        "UPDATE career_stories SET title = $3, situation = $4, task = $5, action = $6, \
         result = $7, skills = $8, source_note_id = $9, updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        story_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(&fields.title)
    .bind(&fields.situation)
    .bind(&fields.task)
    .bind(&fields.action)
    .bind(&fields.result)
    .bind(&fields.skills)
    .bind(fields.source_note_id)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(story)
}

/// Supprime une histoire.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM career_stories WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Nombre d'histoires (tableau de bord).
pub async fn count(pool: &PgPool, user_id: Uuid) -> CoreResult<i64> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM career_stories WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(pool)
            .await?,
    )
}
