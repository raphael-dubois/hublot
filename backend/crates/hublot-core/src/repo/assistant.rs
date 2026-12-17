//! Tables `assistant_conversations` et `assistant_messages` : conversations
//! avec Hublot, toujours filtrées par `user_id`.

use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::assistant::{
    AssistantConversation, AssistantConversationDetail, AssistantMessage,
};
use crate::domain::{AssistantPage, AssistantRole, Page, Pagination};
use crate::error::{CoreError, CoreResult};

macro_rules! conversation_columns {
    () => {
        "id, title, created_at, updated_at"
    };
}

macro_rules! message_columns {
    () => {
        "id, conversation_id, role, content, page, created_at"
    };
}

/// Historique, conversations les plus récentes d'abord.
pub async fn list(
    pool: &PgPool,
    user_id: Uuid,
    limit: Option<i64>,
    offset: Option<i64>,
) -> CoreResult<Page<AssistantConversation>> {
    let page = Pagination::new(limit, offset);
    let total: i64 =
        sqlx::query_scalar("SELECT count(*) FROM assistant_conversations WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(pool)
            .await?;
    let items = sqlx::query_as::<_, AssistantConversation>(concat!(
        "SELECT ",
        conversation_columns!(),
        " FROM assistant_conversations WHERE user_id = $1 \
         ORDER BY updated_at DESC, id LIMIT $2 OFFSET $3"
    ))
    .bind(user_id)
    .bind(page.limit)
    .bind(page.offset)
    .fetch_all(pool)
    .await?;
    Ok(Page { items, total })
}

/// Une conversation de l'utilisateur, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<AssistantConversation> {
    sqlx::query_as::<_, AssistantConversation>(concat!(
        "SELECT ",
        conversation_columns!(),
        " FROM assistant_conversations WHERE id = $1 AND user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Une conversation et tous ses messages, dans l'ordre.
pub async fn detail(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
) -> CoreResult<AssistantConversationDetail> {
    let conversation = get(pool, user_id, id).await?;
    let messages = messages(pool, conversation.id).await?;
    Ok(AssistantConversationDetail {
        conversation,
        messages,
    })
}

/// Commence une conversation.
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    title: &str,
) -> CoreResult<AssistantConversation> {
    Ok(sqlx::query_as::<_, AssistantConversation>(concat!(
        "INSERT INTO assistant_conversations (id, user_id, title) VALUES ($1, $2, $3) RETURNING ",
        conversation_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(title)
    .fetch_one(pool)
    .await?)
}

/// Supprime une conversation et ses messages.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM assistant_conversations WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Ajoute un message et remonte la conversation en tête de l'historique.
/// L'appelant a déjà vérifié que la conversation appartient à l'utilisateur.
pub async fn add_message(
    pool: &PgPool,
    conversation_id: Uuid,
    role: AssistantRole,
    content: &str,
    page: Option<AssistantPage>,
) -> CoreResult<AssistantMessage> {
    let mut tx = pool.begin().await?;
    let message = sqlx::query_as::<_, AssistantMessage>(concat!(
        "INSERT INTO assistant_messages (id, conversation_id, role, content, page, created_at) \
         VALUES ($1, $2, $3, $4, $5, clock_timestamp()) RETURNING ",
        message_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(conversation_id)
    .bind(role)
    .bind(content)
    .bind(page)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("UPDATE assistant_conversations SET updated_at = $2 WHERE id = $1")
        .bind(conversation_id)
        .bind(message.created_at)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(message)
}

/// Retire un message (question restée sans réponse après une erreur de l'IA).
pub async fn delete_message(pool: &PgPool, id: Uuid) -> CoreResult<()> {
    sqlx::query("DELETE FROM assistant_messages WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Tous les messages d'une conversation, du plus ancien au plus récent.
pub async fn messages(pool: &PgPool, conversation_id: Uuid) -> CoreResult<Vec<AssistantMessage>> {
    Ok(sqlx::query_as::<_, AssistantMessage>(concat!(
        "SELECT ",
        message_columns!(),
        " FROM assistant_messages WHERE conversation_id = $1 ORDER BY created_at, id"
    ))
    .bind(conversation_id)
    .fetch_all(pool)
    .await?)
}

/// Les `limit` derniers messages, du plus ancien au plus récent (mémoire de
/// la conversation envoyée à l'IA).
pub async fn recent_messages(
    pool: &PgPool,
    conversation_id: Uuid,
    limit: i64,
) -> CoreResult<Vec<AssistantMessage>> {
    let mut messages = sqlx::query_as::<_, AssistantMessage>(concat!(
        "SELECT ",
        message_columns!(),
        " FROM assistant_messages WHERE conversation_id = $1 \
         ORDER BY created_at DESC, id DESC LIMIT $2"
    ))
    .bind(conversation_id)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    messages.reverse();
    Ok(messages)
}

/// Toutes les conversations complètes de l'utilisateur (export).
pub async fn list_all(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<Vec<AssistantConversationDetail>> {
    let conversations = sqlx::query_as::<_, AssistantConversation>(concat!(
        "SELECT ",
        conversation_columns!(),
        " FROM assistant_conversations WHERE user_id = $1 ORDER BY created_at, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    let mut all = Vec::with_capacity(conversations.len());
    for conversation in conversations {
        let messages = messages(pool, conversation.id).await?;
        all.push(AssistantConversationDetail {
            conversation,
            messages,
        });
    }
    Ok(all)
}
