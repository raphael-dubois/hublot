//! Table `users` : création, lecture et mise à jour des comptes.
//!
//! Le hash du mot de passe n'est lu que par [`find_credentials_by_email`] et
//! [`find_password_hash`] : il ne fait jamais partie de l'objet `User`.

use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::user::User;
use crate::error::{CoreError, CoreResult};
use crate::messages;

/// Colonnes de l'objet `User` du contrat (booléens calculés en SQL).
macro_rules! user_columns {
    () => {
        "id, email, display_name, avatar_url, \
         password_hash IS NOT NULL AS has_password, \
         linkedin_sub IS NOT NULL AS linkedin_connected, \
         onboarding_completed, created_at"
    };
}
pub(crate) use user_columns;

/// Données nécessaires à la connexion par e-mail.
#[derive(Debug, sqlx::FromRow)]
pub struct UserCredentials {
    pub id: Uuid,
    pub password_hash: Option<String>,
}

/// Nouveau compte à insérer.
#[derive(Debug)]
pub struct NewUser<'a> {
    pub email: &'a str,
    pub password_hash: Option<&'a str>,
    pub display_name: &'a str,
    pub avatar_url: Option<&'a str>,
    pub linkedin_sub: Option<&'a str>,
}

/// Crée un compte. `409 CONFLICT` si l'e-mail est déjà utilisé.
pub async fn create(executor: impl PgExecutor<'_>, user: &NewUser<'_>) -> CoreResult<User> {
    sqlx::query_as::<_, User>(concat!(
        "INSERT INTO users (id, email, password_hash, display_name, avatar_url, linkedin_sub) \
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ",
        user_columns!()
    ))
    .bind(Uuid::new_v4())
    .bind(user.email)
    .bind(user.password_hash)
    .bind(user.display_name)
    .bind(user.avatar_url)
    .bind(user.linkedin_sub)
    .fetch_one(executor)
    .await
    .map_err(|err| match &err {
        sqlx::Error::Database(db) if db.constraint() == Some("users_email_key") => {
            CoreError::Conflict(messages::error::EMAIL_TAKEN)
        }
        sqlx::Error::Database(db) if db.constraint() == Some("users_linkedin_sub_key") => {
            CoreError::LinkedinAlreadyLinked
        }
        _ => CoreError::Database(err),
    })
}

/// Lit un compte par son identifiant.
pub async fn find_by_id(pool: &PgPool, user_id: Uuid) -> CoreResult<Option<User>> {
    Ok(sqlx::query_as::<_, User>(concat!(
        "SELECT ",
        user_columns!(),
        " FROM users WHERE id = $1"
    ))
    .bind(user_id)
    .fetch_optional(pool)
    .await?)
}

/// Vrai si ce compte est le premier créé sur ce serveur : celui de la personne qui
/// a installé Hublot.
pub async fn is_first(pool: &PgPool, user_id: Uuid) -> CoreResult<bool> {
    let first: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM users ORDER BY created_at, id LIMIT 1")
            .fetch_optional(pool)
            .await?;
    Ok(first == Some(user_id))
}

/// La personne est là. C'est noté une fois par jour au plus : la carte SD d'un
/// Raspberry Pi s'use à chaque écriture.
pub async fn note_visit(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query(
        "UPDATE users SET last_visit_at = now() \
         WHERE id = $1 AND last_visit_at < now() - interval '1 day'",
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Identifiant et hash du mot de passe pour un e-mail (déjà normalisé).
pub async fn find_credentials_by_email(
    pool: &PgPool,
    email: &str,
) -> CoreResult<Option<UserCredentials>> {
    Ok(sqlx::query_as::<_, UserCredentials>(
        "SELECT id, password_hash FROM users WHERE lower(email) = lower($1)",
    )
    .bind(email)
    .fetch_optional(pool)
    .await?)
}

/// Hash du mot de passe d'un utilisateur (`None` = compte sans mot de passe).
pub async fn find_password_hash(pool: &PgPool, user_id: Uuid) -> CoreResult<Option<String>> {
    Ok(
        sqlx::query_scalar::<_, Option<String>>("SELECT password_hash FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(pool)
            .await?
            .flatten(),
    )
}

/// Change le nom affiché.
pub async fn update_display_name(
    pool: &PgPool,
    user_id: Uuid,
    display_name: &str,
) -> CoreResult<User> {
    Ok(sqlx::query_as::<_, User>(concat!(
        "UPDATE users SET display_name = $2, updated_at = now() WHERE id = $1 RETURNING ",
        user_columns!()
    ))
    .bind(user_id)
    .bind(display_name)
    .fetch_one(pool)
    .await?)
}

/// Marque l'onboarding comme terminé (idempotent).
pub async fn complete_onboarding(pool: &PgPool, user_id: Uuid) -> CoreResult<User> {
    Ok(sqlx::query_as::<_, User>(concat!(
        "UPDATE users SET onboarding_completed = true, updated_at = now() WHERE id = $1 RETURNING ",
        user_columns!()
    ))
    .bind(user_id)
    .fetch_one(pool)
    .await?)
}

/// Remplace le hash du mot de passe.
pub async fn update_password_hash(pool: &PgPool, user_id: Uuid, hash: &str) -> CoreResult<()> {
    sqlx::query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1")
        .bind(user_id)
        .bind(hash)
        .execute(pool)
        .await?;
    Ok(())
}

/// Compte lié à un identifiant LinkedIn (`sub`).
pub async fn find_by_linkedin_sub(pool: &PgPool, sub: &str) -> CoreResult<Option<User>> {
    Ok(sqlx::query_as::<_, User>(concat!(
        "SELECT ",
        user_columns!(),
        " FROM users WHERE linkedin_sub = $1"
    ))
    .bind(sub)
    .fetch_optional(pool)
    .await?)
}

/// Lie un compte LinkedIn ; la photo n'est reprise que si le compte n'en a
/// pas. `409 LINKEDIN_ALREADY_LINKED` si ce `sub` appartient à un autre compte.
pub async fn link_linkedin(
    pool: &PgPool,
    user_id: Uuid,
    sub: &str,
    avatar_url: Option<&str>,
) -> CoreResult<User> {
    sqlx::query_as::<_, User>(concat!(
        "UPDATE users SET linkedin_sub = $2, avatar_url = coalesce(avatar_url, $3), \
         updated_at = now() WHERE id = $1 RETURNING ",
        user_columns!()
    ))
    .bind(user_id)
    .bind(sub)
    .bind(avatar_url)
    .fetch_one(pool)
    .await
    .map_err(|err| match &err {
        sqlx::Error::Database(db) if db.constraint() == Some("users_linkedin_sub_key") => {
            CoreError::LinkedinAlreadyLinked
        }
        _ => CoreError::Database(err),
    })
}

/// Délie le compte LinkedIn.
pub async fn unlink_linkedin(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("UPDATE users SET linkedin_sub = NULL, updated_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Supprime le compte et, en cascade, toutes ses données.
pub async fn delete(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}
