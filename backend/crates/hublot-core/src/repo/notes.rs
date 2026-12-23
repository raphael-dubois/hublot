//! Table `notes` : journal de bord, toujours filtré par `user_id`.

use chrono::{DateTime, Utc};
use sqlx::{PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::domain::note::{Note, NoteFields, NoteQuery};
use crate::domain::{Page, Pagination};
use crate::error::{CoreError, CoreResult};
use crate::repo::like_pattern;
use crate::repo::storage::AccountWrite;

macro_rules! note_columns {
    () => {
        "id, title, content, kind, application_id, is_private, tags, stories_extracted_at, \
         created_at, updated_at"
    };
}

fn push_filters(builder: &mut QueryBuilder<Postgres>, user_id: Uuid, query: &NoteQuery) {
    builder.push(" WHERE user_id = ").push_bind(user_id);
    if let Some(kind) = query.kind {
        builder.push(" AND kind = ").push_bind(kind);
    }
    if let Some(application_id) = query.application_id {
        builder
            .push(" AND application_id = ")
            .push_bind(application_id);
    }
    if let Some(q) = &query.q {
        let pattern = like_pattern(q);
        builder
            .push(" AND (title ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR content ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR array_to_string(tags, ' ') ILIKE ")
            .push_bind(pattern)
            .push(")");
    }
}

/// Liste filtrée, triée par `updated_at` décroissant (`GET /api/notes`).
pub async fn list(pool: &PgPool, user_id: Uuid, query: &NoteQuery) -> CoreResult<Page<Note>> {
    let page = Pagination::new(query.limit, query.offset);

    let mut count = QueryBuilder::new("SELECT count(*) FROM notes");
    push_filters(&mut count, user_id, query);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;

    let mut select = QueryBuilder::new(concat!("SELECT ", note_columns!(), " FROM notes"));
    push_filters(&mut select, user_id, query);
    select
        .push(" ORDER BY updated_at DESC, id LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    let items = select.build_query_as::<Note>().fetch_all(pool).await?;

    Ok(Page { items, total })
}

/// Une note de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<Note> {
    sqlx::query_as::<_, Note>(concat!(
        "SELECT ",
        note_columns!(),
        " FROM notes WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Crée une note.
pub async fn create(pool: &PgPool, user_id: Uuid, fields: &NoteFields) -> CoreResult<Note> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let note = sqlx::query_as::<_, Note>(concat!(
        "INSERT INTO notes (id, user_id, title, content, kind, application_id, is_private, tags) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ",
        note_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&fields.title)
    .bind(&fields.content)
    .bind(fields.kind)
    .bind(fields.application_id)
    .bind(fields.is_private)
    .bind(&fields.tags)
    .fetch_one(&mut *write.tx)
    .await?;
    write.commit().await?;
    Ok(note)
}

/// Enregistre tous les champs modifiables (après un PATCH appliqué en mémoire).
pub async fn update(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    fields: &NoteFields,
) -> CoreResult<Note> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    let note = sqlx::query_as::<_, Note>(concat!(
        "UPDATE notes SET title = $3, content = $4, kind = $5, application_id = $6, \
         is_private = $7, tags = $8, updated_at = now() \
         WHERE id = $1 AND user_id = $2 RETURNING ",
        note_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .bind(&fields.title)
    .bind(&fields.content)
    .bind(fields.kind)
    .bind(fields.application_id)
    .bind(fields.is_private)
    .bind(&fields.tags)
    .fetch_optional(&mut *write.tx)
    .await?
    .ok_or(CoreError::NotFound)?;
    write.commit().await?;
    Ok(note)
}

/// Supprime une note.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM notes WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Nombre de notes créées depuis `since` (tableau de bord).
pub async fn count_created_since(
    pool: &PgPool,
    user_id: Uuid,
    since: DateTime<Utc>,
) -> CoreResult<i64> {
    Ok(sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM notes WHERE user_id = $1 AND created_at >= $2",
    )
    .bind(user_id)
    .bind(since)
    .fetch_one(pool)
    .await?)
}

/// Notes **non privées** liées à une candidature, pour le contexte IA.
/// Le filtre `is_private = false` est la garantie côté base : une note
/// privée ne peut pas sortir de cette fonction.
pub async fn list_shareable_for_application(
    pool: &PgPool,
    user_id: Uuid,
    application_id: Uuid,
    limit: i64,
) -> CoreResult<Vec<Note>> {
    Ok(sqlx::query_as::<_, Note>(concat!(
        "SELECT ",
        note_columns!(),
        " FROM notes WHERE user_id = $1 AND application_id = $2 AND is_private = false \
         ORDER BY updated_at DESC, id LIMIT $3"
    ))
    .bind(user_id)
    .bind(application_id)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Mémorise la date de la dernière extraction d'histoires STAR.
pub async fn mark_stories_extracted(
    executor: impl sqlx::PgExecutor<'_>,
    user_id: Uuid,
    id: Uuid,
) -> CoreResult<Note> {
    sqlx::query_as::<_, Note>(concat!(
        "UPDATE notes SET stories_extracted_at = now() WHERE id = $1 AND user_id = $2 RETURNING ",
        note_columns!()
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(executor)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Dernières notes **non privées** du journal de bord (`work_journal`), pour
/// préparer un entretien annuel ou une négociation salariale.
pub async fn list_shareable_recent_journal(
    pool: &PgPool,
    user_id: Uuid,
    limit: i64,
) -> CoreResult<Vec<Note>> {
    Ok(sqlx::query_as::<_, Note>(concat!(
        "SELECT ",
        note_columns!(),
        " FROM notes WHERE user_id = $1 AND kind = 'work_journal' AND is_private = false \
         ORDER BY updated_at DESC, id LIMIT $2"
    ))
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Toutes les notes, privées comprises (export RGPD : ce sont ses données).
pub async fn list_all(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Note>> {
    Ok(sqlx::query_as::<_, Note>(concat!(
        "SELECT ",
        note_columns!(),
        " FROM notes WHERE user_id = $1 ORDER BY created_at, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
