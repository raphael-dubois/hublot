//! Suivi des compétences (contrat, section 4.13).

use axum::extract::{Path, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use hublot_core::ai::skill_plan;
use hublot_core::domain::skill::{NewSkill, Skill, SkillPatch, SkillsOverview, skill_key};
use hublot_core::excel::ExcelExport;
use hublot_core::{CoreError, repo};

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody};
use crate::gate::run_in_place;
use crate::state::AppState;

/// Routes des compétences.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/skills", get(list).post(create))
        // « Export » peut aussi être une compétence : le fichier partage son
        // adresse, et n'existe qu'en `GET`.
        .route(
            "/api/skills/{key}",
            get(export).patch(update).delete(remove),
        )
        .route("/api/skills/{key}/plan", post(plan))
}

/// `GET /api/skills`.
async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<SkillsOverview>> {
    Ok(Json(
        repo::skills::overview(&state.pool, auth_user.id()).await?,
    ))
}

/// `POST /api/skills` → `201`. Une compétence déjà connue change de statut et
/// garde son plan.
async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<NewSkill>,
) -> ApiResult<(StatusCode, Json<Skill>)> {
    let (name, status) = input.validate()?;
    let key = skill_key(&name);
    let known = repo::skills::get(&state.pool, auth_user.id(), &key)
        .await
        .ok();
    let plan = known.and_then(|skill| skill.plan);
    repo::skills::save(&state.pool, auth_user.id(), &name, status, plan.as_ref()).await?;
    let skill = repo::skills::get(&state.pool, auth_user.id(), &key).await?;
    Ok((StatusCode::CREATED, Json(skill)))
}

/// `GET /api/skills/export` : fichier Excel à montrer à un conseiller. Il se
/// prépare en mémoire, dans les mêmes places que l'export complet du compte.
async fn export(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(key): Path<String>,
) -> ApiResult<Response> {
    if key != "export" {
        return Err(CoreError::NotFound.into());
    }
    let place = state.export_gate.enter().await?;
    let data = ExcelExport::load(&state.pool, &auth_user.user).await?;
    let file = run_in_place(place, move || data.write()).await?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"hublot-competences.xlsx\"",
            ),
        ],
        file,
    )
        .into_response())
}

/// `PATCH /api/skills/{key}` : statut et étapes cochées.
async fn update(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(key): Path<String>,
    JsonBody(patch): JsonBody<SkillPatch>,
) -> ApiResult<Json<Skill>> {
    let current = repo::skills::get(&state.pool, auth_user.id(), &key).await?;
    let (status, plan) = patch.apply(&current)?;
    repo::skills::save(
        &state.pool,
        auth_user.id(),
        &current.name,
        status,
        plan.as_ref(),
    )
    .await?;
    Ok(Json(
        repo::skills::get(&state.pool, auth_user.id(), &key).await?,
    ))
}

/// `DELETE /api/skills/{key}` → `204` : le statut redevient automatique.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(key): Path<String>,
) -> ApiResult<StatusCode> {
    repo::skills::delete(&state.pool, auth_user.id(), &key).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/skills/{key}/plan` 🤖 : écrit le plan d'apprentissage, à la place
/// du précédent.
async fn plan(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(key): Path<String>,
) -> ApiResult<Json<Skill>> {
    Ok(Json(
        skill_plan::write_plan(&state.pool, &state.ai, &auth_user.user, &key).await?,
    ))
}
