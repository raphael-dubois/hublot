//! Certifications d'une personne : tables `user_certifications` et
//! `certification_advice`, toujours filtrées par `user_id`.

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::certification::{
    CertificationsOverview, Recommendation, UserCertification, advice_basis, advice_expired,
};
use crate::domain::skill::Skill;
use crate::domain::{CertificationSource, CertificationStatus, SkillStatus};
use crate::error::{CoreError, CoreResult};
use crate::repo::catalogue::{self, certification_columns, is_active};
use crate::repo::storage::AccountWrite;
use crate::{registry, repo};

macro_rules! user_certifications {
    () => {
        concat!(
            "SELECT ",
            certification_columns!(),
            ", u.status, u.reason, u.skills, u.updated_at \
             FROM user_certifications u JOIN certifications c ON c.id = u.certification_id "
        )
    };
}

/// Certifications de la personne : les conseils dans leur ordre, puis celles
/// qu'elle prépare, qu'elle a, et qu'elle a écartées. Un conseil sorti du
/// registre entre-temps disparaît.
pub async fn list(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<UserCertification>> {
    Ok(sqlx::query_as::<_, UserCertification>(concat!(
        user_certifications!(),
        "WHERE u.user_id = $1 AND (u.status <> 'suggested' OR ",
        is_active!(),
        ") ORDER BY array_position(ARRAY['suggested', 'planned', 'passed', 'dismissed'], u.status), \
         u.position, u.updated_at DESC, c.title"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Réponse de `GET /api/certifications`.
pub async fn overview(pool: &PgPool, user_id: Uuid) -> CoreResult<CertificationsOverview> {
    let items = list(pool, user_id).await?;
    let last: Option<(Vec<u8>, DateTime<Utc>)> =
        sqlx::query_as("SELECT basis, recommended_at FROM certification_advice WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(pool)
            .await?;
    let outdated = match last {
        Some((basis, at)) => {
            advice_expired(at, Utc::now()) || basis != current_basis(pool, user_id).await?
        }
        None => true,
    };
    let published_on = catalogue::published_on(pool, CertificationSource::FranceCompetences)
        .await?
        .unwrap_or_else(|| registry::lists::registry().published_on);
    Ok(CertificationsOverview {
        total: items.len(),
        items,
        outdated,
        catalogue_updated_at: published_on,
    })
}

/// Empreinte actuelle du poste visé et des compétences à développer.
async fn current_basis(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<u8>> {
    let profile = repo::profiles::get(pool, user_id).await?;
    let skills = repo::skills::overview(pool, user_id).await?.items;
    Ok(basis(profile.target_role.as_deref(), &skills))
}

/// Empreinte d'un poste visé et des compétences à développer d'un suivi.
pub fn basis(target_role: Option<&str>, skills: &[Skill]) -> Vec<u8> {
    let to_learn = skills.iter().filter(|skill| is_to_learn(skill));
    advice_basis(target_role, to_learn.map(|skill| skill.key.as_str()))
}

/// Une compétence reste à développer tant qu'elle n'est pas acquise.
pub fn is_to_learn(skill: &Skill) -> bool {
    matches!(skill.status, SkillStatus::ToLearn | SkillStatus::Learning)
}

/// Enregistre le choix de la personne (`PUT /api/certifications/{id}`). Une
/// certification absente du catalogue : `404 NOT_FOUND`.
pub async fn choose(
    pool: &PgPool,
    user_id: Uuid,
    id: &str,
    status: CertificationStatus,
) -> CoreResult<UserCertification> {
    let known: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM certifications WHERE id = $1)")
            .bind(id)
            .fetch_one(pool)
            .await?;
    if !known {
        return Err(CoreError::NotFound);
    }
    let mut write = AccountWrite::begin(pool, user_id).await?;
    sqlx::query(
        "INSERT INTO user_certifications (user_id, certification_id, status) VALUES ($1, $2, $3) \
         ON CONFLICT (user_id, certification_id) \
         DO UPDATE SET status = EXCLUDED.status, updated_at = now()",
    )
    .bind(user_id)
    .bind(id)
    .bind(status)
    .execute(&mut *write.tx)
    .await?;
    let chosen = sqlx::query_as::<_, UserCertification>(concat!(
        user_certifications!(),
        "WHERE u.user_id = $1 AND u.certification_id = $2"
    ))
    .bind(user_id)
    .bind(id)
    .fetch_one(&mut *write.tx)
    .await?;
    write.commit().await?;
    Ok(chosen)
}

/// Retire une certification de la liste de la personne.
pub async fn remove(pool: &PgPool, user_id: Uuid, id: &str) -> CoreResult<()> {
    let result =
        sqlx::query("DELETE FROM user_certifications WHERE user_id = $1 AND certification_id = $2")
            .bind(user_id)
            .bind(id)
            .execute(pool)
            .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Remplace les conseils par ceux-ci, et retient ce qui a servi à les donner.
/// Une certification sur laquelle la personne s'est décidée entre-temps garde
/// son statut.
pub async fn save_recommendations(
    pool: &PgPool,
    user_id: Uuid,
    basis: &[u8],
    recommendations: &[Recommendation],
) -> CoreResult<()> {
    let mut write = AccountWrite::begin(pool, user_id).await?;
    sqlx::query("DELETE FROM user_certifications WHERE user_id = $1 AND status = 'suggested'")
        .bind(user_id)
        .execute(&mut *write.tx)
        .await?;
    for (position, recommendation) in (0_i16..).zip(recommendations) {
        sqlx::query(
            "INSERT INTO user_certifications \
               (user_id, certification_id, status, reason, skills, position) \
             VALUES ($1, $2, 'suggested', $3, $4, $5) \
             ON CONFLICT (user_id, certification_id) DO NOTHING",
        )
        .bind(user_id)
        .bind(&recommendation.id)
        .bind(&recommendation.reason)
        .bind(&recommendation.skills)
        .bind(position)
        .execute(&mut *write.tx)
        .await?;
    }
    sqlx::query(
        "INSERT INTO certification_advice (user_id, basis) VALUES ($1, $2) \
         ON CONFLICT (user_id) DO UPDATE SET basis = EXCLUDED.basis, recommended_at = now()",
    )
    .bind(user_id)
    .bind(basis)
    .execute(&mut *write.tx)
    .await?;
    write.commit().await
}

/// Efface les conseils : il n'y a pas, ou plus, de quoi en donner.
pub async fn forget_recommendations(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query(
        "WITH suggested AS (DELETE FROM user_certifications \
           WHERE user_id = $1 AND status = 'suggested') \
         DELETE FROM certification_advice WHERE user_id = $1",
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Titres des certifications qu'une personne a obtenues, pour le contexte de l'IA.
pub async fn passed_titles(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<String>> {
    Ok(sqlx::query_scalar(
        "SELECT c.title FROM user_certifications u \
         JOIN certifications c ON c.id = u.certification_id \
         WHERE u.user_id = $1 AND u.status = 'passed' \
         ORDER BY u.updated_at DESC, c.title LIMIT 20",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
