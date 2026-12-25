//! Suivi des compétences : table `tracked_skills`, et lecture de ce que le
//! profil, les réalisations, les annonces et les simulations en disent.

use std::collections::HashMap;

use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::SkillStatus;
use crate::domain::application::OfferSkill;
use crate::domain::profile::MAX_ITEMS as MAX_PROFILE_SKILLS;
use crate::domain::skill::{
    MAX_TRACKED_SKILLS, PracticeScore, Skill, SkillPlan, SkillSources, SkillsOverview,
    TrackedSkill, build_skills, skill_key,
};
use crate::error::{CoreError, CoreResult};
use crate::messages::field as msg;
use crate::repo::storage::AccountWrite;

/// Candidatures en cours : seules leurs annonces comptent dans le suivi.
macro_rules! open_applications {
    () => {
        "user_id = $1 AND status IN ('wishlist', 'applied', 'interview', 'offer')"
    };
}

/// Suivi complet (`GET /api/skills`), les compétences les plus demandées d'abord.
pub async fn overview(pool: &PgPool, user_id: Uuid) -> CoreResult<SkillsOverview> {
    let items = build_skills(sources(pool, user_id, Stories::All).await?);
    let (offers_analyzed, offers_todo): (i64, i64) = sqlx::query_as(concat!(
        "SELECT count(*) FILTER (WHERE match_analysis IS NOT NULL AND NOT analysis_todo), \
         count(*) FILTER (WHERE analysis_todo) FROM applications WHERE ",
        open_applications!()
    ))
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(SkillsOverview {
        total: items.len(),
        items,
        offers_analyzed,
        offers_todo,
    })
}

/// Une compétence du suivi, sinon `404 NOT_FOUND`.
pub async fn get(pool: &PgPool, user_id: Uuid, key: &str) -> CoreResult<Skill> {
    build_skills(sources(pool, user_id, Stories::All).await?)
        .into_iter()
        .find(|skill| skill.key == key)
        .ok_or(CoreError::NotFound)
}

/// Suivi à montrer à quelqu'un d'autre (export Excel) : les réalisations tirées
/// d'une note devenue privée n'y comptent pas.
pub async fn list_to_share(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Skill>> {
    let sources = sources(pool, user_id, Stories::WithoutPrivateNotes).await?;
    Ok(build_skills(sources))
}

/// Réalisations lues pour établir un suivi.
#[derive(PartialEq)]
enum Stories {
    All,
    WithoutPrivateNotes,
}

async fn sources(pool: &PgPool, user_id: Uuid, stories: Stories) -> CoreResult<SkillSources> {
    let profile: Option<Vec<String>> =
        sqlx::query_scalar("SELECT skills FROM profiles WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(pool)
            .await?;
    let stories = sqlx::query_scalar(
        "SELECT skills FROM career_stories WHERE user_id = $1 AND skills <> '{}' \
         AND ($2 OR NOT EXISTS (SELECT 1 FROM notes \
         WHERE notes.id = career_stories.source_note_id AND notes.is_private)) \
         ORDER BY updated_at DESC, id",
    )
    .bind(user_id)
    .bind(stories == Stories::All)
    .fetch_all(pool)
    .await?;
    let offers: Vec<Json<Vec<OfferSkill>>> = sqlx::query_scalar(concat!(
        "SELECT match_analysis -> 'skills' FROM applications WHERE ",
        open_applications!(),
        " AND jsonb_typeof(match_analysis -> 'skills') = 'array' ORDER BY updated_at DESC, id"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(SkillSources {
        profile: profile.unwrap_or_default(),
        stories,
        offers: offers.into_iter().map(|Json(skills)| skills).collect(),
        tracked: list_tracked(pool, user_id).await?,
        practice: practice_scores(pool, user_id).await?,
    })
}

/// Note de chaque compétence visée par une simulation terminée, de la plus
/// ancienne à la plus récente. Un bilan sans note n'en donne aucune.
async fn practice_scores(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<PracticeScore>> {
    Ok(sqlx::query_as(
        "SELECT skill ->> 'name' AS name, (skill ->> 'score')::integer AS score, ended_at \
         FROM mock_interviews, jsonb_array_elements(evaluation -> 'skills') AS skill \
         WHERE user_id = $1 AND status = 'completed' AND focus_skills <> '{}' \
         ORDER BY ended_at, id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Annonce qui demande une compétence, telle que l'IA la lit pour écrire un plan.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct AskingOffer {
    pub job_title: String,
    pub offer_text: Option<String>,
    /// Vrai si l'annonce l'exige, faux si elle la présente comme un plus.
    pub required: bool,
}

/// Annonces des candidatures en cours qui demandent la compétence : d'abord
/// celles qui l'exigent, puis les plus récentes.
pub async fn offers_asking(
    pool: &PgPool,
    user_id: Uuid,
    key: &str,
    limit: i64,
) -> CoreResult<Vec<AskingOffer>> {
    Ok(sqlx::query_as(concat!(
        "SELECT job_title, offer_text, match_analysis -> 'skills' @> \
         jsonb_build_array(jsonb_build_object('key', $2::text, 'importance', 'required')) \
         AS required FROM applications WHERE ",
        open_applications!(),
        " AND match_analysis -> 'skills' @> \
         jsonb_build_array(jsonb_build_object('key', $2::text)) \
         ORDER BY required DESC, updated_at DESC, id LIMIT $3"
    ))
    .bind(user_id)
    .bind(key)
    .bind(limit)
    .fetch_all(pool)
    .await?)
}

/// Entreprises dont l'annonce demande chaque compétence, par clé et par ordre
/// alphabétique (candidatures en cours).
pub async fn companies_asking(
    pool: &PgPool,
    user_id: Uuid,
) -> CoreResult<HashMap<String, Vec<String>>> {
    let companies: Vec<(String, Vec<String>)> = sqlx::query_as(concat!(
        "SELECT skill, array_agg(DISTINCT company) FROM applications, \
         jsonb_object_keys(offer_skills) AS skill WHERE ",
        open_applications!(),
        " GROUP BY skill"
    ))
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(companies.into_iter().collect())
}

/// Compétences dont la personne a choisi le statut (aussi pour l'export RGPD).
pub async fn list_tracked(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<TrackedSkill>> {
    Ok(sqlx::query_as(
        "SELECT key, name, status, plan, created_at, updated_at FROM tracked_skills \
         WHERE user_id = $1 ORDER BY created_at, key",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Refuse une compétence de plus si la personne en suit déjà trop. À appeler
/// aussi avant d'écrire un plan, pour ne pas dépenser un appel à l'IA pour rien.
pub async fn ensure_can_track(
    executor: impl PgExecutor<'_>,
    user_id: Uuid,
    key: &str,
) -> CoreResult<()> {
    let others: i64 =
        sqlx::query_scalar("SELECT count(*) FROM tracked_skills WHERE user_id = $1 AND key <> $2")
            .bind(user_id)
            .bind(key)
            .fetch_one(executor)
            .await?;
    if others >= MAX_TRACKED_SKILLS {
        return Err(CoreError::field("name", msg::TOO_MANY_ITEMS));
    }
    Ok(())
}

/// Enregistre le statut choisi par la personne, et le plan. Une compétence
/// acquise rejoint le profil : les prochaines analyses en tiendront compte.
pub async fn save(
    pool: &PgPool,
    user_id: Uuid,
    name: &str,
    status: SkillStatus,
    plan: Option<&SkillPlan>,
) -> CoreResult<()> {
    let key = skill_key(name);
    let mut write = AccountWrite::begin(pool, user_id).await?;
    ensure_can_track(&mut *write.tx, user_id, &key).await?;
    sqlx::query(
        "INSERT INTO tracked_skills (user_id, key, name, status, plan) \
         VALUES ($1, $2, $3, $4, $5) \
         ON CONFLICT (user_id, key) DO UPDATE SET name = EXCLUDED.name, \
         status = EXCLUDED.status, plan = EXCLUDED.plan, updated_at = now()",
    )
    .bind(user_id)
    .bind(&key)
    .bind(name)
    .bind(status)
    .bind(plan.map(Json))
    .execute(&mut *write.tx)
    .await?;
    if status == SkillStatus::Acquired {
        add_to_profile(&mut write.tx, user_id, &key, name).await?;
    }
    write.commit().await
}

/// Ajoute la compétence au profil, sauf si elle y est déjà ou s'il est plein.
async fn add_to_profile(
    connection: &mut PgConnection,
    user_id: Uuid,
    key: &str,
    name: &str,
) -> CoreResult<()> {
    let skills: Vec<String> =
        sqlx::query_scalar("SELECT skills FROM profiles WHERE user_id = $1 FOR UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *connection)
            .await?
            .unwrap_or_default();
    if skills.len() >= MAX_PROFILE_SKILLS || skills.iter().any(|known| skill_key(known) == key) {
        return Ok(());
    }
    sqlx::query(
        "UPDATE profiles SET skills = array_append(skills, $2), updated_at = now() \
         WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(name)
    .execute(&mut *connection)
    .await?;
    Ok(())
}

/// Rend le statut automatique et oublie le plan.
pub async fn delete(pool: &PgPool, user_id: Uuid, key: &str) -> CoreResult<()> {
    let result = sqlx::query("DELETE FROM tracked_skills WHERE user_id = $1 AND key = $2")
        .bind(user_id)
        .bind(key)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}
