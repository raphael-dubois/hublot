//! Table `profiles` : un profil par utilisateur, créé vide à l'inscription.

use sqlx::types::Json;
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::profile::{Profile, ValidProfile};
use crate::error::{CoreError, CoreResult};

macro_rules! profile_columns {
    () => {
        "situation, contract_types, target_role, experience_level, location, skills, \
         experiences, education, summary, current_job, interview_language, updated_at"
    };
}

/// Crée le profil vide (valeurs par défaut du contrat).
pub async fn create_empty(executor: impl PgExecutor<'_>, user_id: Uuid) -> CoreResult<()> {
    sqlx::query("INSERT INTO profiles (user_id) VALUES ($1)")
        .bind(user_id)
        .execute(executor)
        .await?;
    Ok(())
}

/// Profil de l'utilisateur.
pub async fn get(pool: &PgPool, user_id: Uuid) -> CoreResult<Profile> {
    sqlx::query_as::<_, Profile>(concat!(
        "SELECT ",
        profile_columns!(),
        " FROM profiles WHERE user_id = $1"
    ))
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}

/// Remplace entièrement le profil (`PUT /api/profile`).
pub async fn replace(pool: &PgPool, user_id: Uuid, profile: &ValidProfile) -> CoreResult<Profile> {
    sqlx::query_as::<_, Profile>(concat!(
        "UPDATE profiles SET situation = $2, contract_types = $3, target_role = $4, \
         experience_level = $5, location = $6, skills = $7, experiences = $8, \
         education = $9, summary = $10, current_job = $11, interview_language = $12, \
         updated_at = now() WHERE user_id = $1 RETURNING ",
        profile_columns!()
    ))
    .bind(user_id)
    .bind(profile.situation)
    .bind(&profile.contract_types)
    .bind(&profile.target_role)
    .bind(profile.experience_level)
    .bind(&profile.location)
    .bind(&profile.skills)
    .bind(Json(&profile.experiences))
    .bind(Json(&profile.education))
    .bind(&profile.summary)
    .bind(profile.current_job.as_ref().map(Json))
    .bind(profile.interview_language)
    .fetch_optional(pool)
    .await?
    .ok_or(CoreError::NotFound)
}
