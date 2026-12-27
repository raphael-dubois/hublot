//! Recherche d'offres d'emploi (contrat, section 4.15).

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use hublot_core::domain::JobSearchAccess;
use hublot_core::domain::job_search::{
    JobCriteria, JobCriteriaInput, JobOffer, JobOfferDetail, JobOfferPatch, JobSearch,
};
use hublot_core::domain::user::User;
use hublot_core::job_search::{self, Tracking};
use hublot_core::{CoreError, CoreResult, repo};
use time::{OffsetDateTime, SignedDuration};

use crate::config::JobSearchAudience;
use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, ResourceId};
use crate::state::AppState;

/// La même recherche relancée dans la minute n'apporte rien : le résultat gardé
/// est renvoyé, sans déranger le service.
const SAME_RESULT_SECONDS: i64 = 60;

/// Routes de la recherche d'offres.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/job-search", get(overview).put(search))
        .route("/api/job-search/refresh", post(refresh))
        .route("/api/job-search/seen", post(seen))
        .route("/api/job-offers/{id}", get(offer).patch(hide))
        .route("/api/job-offers/{id}/application", post(track))
}

/// Ce que ce compte peut faire de la recherche d'offres (`JOB_SEARCH_ACCESS`).
pub async fn access(state: &AppState, user: &User) -> CoreResult<JobSearchAccess> {
    let open = match &state.config.job_search_audience {
        JobSearchAudience::Nobody => return Ok(JobSearchAccess::Off),
        JobSearchAudience::Everyone => true,
        JobSearchAudience::Emails(emails) => emails.contains(&user.email.to_lowercase()),
        JobSearchAudience::Owner => repo::users::is_first(&state.pool, user.id).await?,
    };
    Ok(if open {
        JobSearchAccess::Open
    } else {
        JobSearchAccess::Reserved
    })
}

/// `403 JOB_SEARCH_RESERVED` si la recherche n'est pas ouverte à ce compte.
async fn ensure_open(state: &AppState, user: &User) -> CoreResult<()> {
    match access(state, user).await? {
        JobSearchAccess::Open => Ok(()),
        JobSearchAccess::Reserved | JobSearchAccess::Off => Err(CoreError::JobSearchReserved),
    }
}

/// `GET /api/job-search` : les offres gardées, sans rien demander au service.
async fn overview(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<JobSearch>> {
    let access = access(&state, &auth_user.user).await?;
    Ok(Json(match access {
        JobSearchAccess::Open => job_search::overview(&state.pool, auth_user.id()).await?,
        closed => JobSearch::closed(closed),
    }))
}

/// `PUT /api/job-search` : cherche avec de nouveaux critères.
async fn search(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<JobCriteriaInput>,
) -> ApiResult<Json<JobSearch>> {
    ensure_open(&state, &auth_user.user).await?;
    let criteria = input.validate()?;
    run(&state, &auth_user, criteria, true).await
}

/// `POST /api/job-search/refresh` : cherche de nouveau avec les mêmes critères.
async fn refresh(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<Json<JobSearch>> {
    ensure_open(&state, &auth_user.user).await?;
    let saved = repo::job_search::get(&state.pool, auth_user.id()).await?;
    let last = saved.ok_or(CoreError::NotFound)?;
    run(&state, &auth_user, last.criteria, false).await
}

/// Cherche chez le service, sauf si la même recherche vient de répondre.
async fn run(
    state: &AppState,
    auth_user: &AuthUser,
    criteria: JobCriteria,
    watched: bool,
) -> ApiResult<Json<JobSearch>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    // La dernière recherche est relue une fois la place obtenue : pendant l'attente,
    // un autre onglet a peut-être déjà posé la même question.
    let place = state.job_search_gate.enter().await?;
    let recent = OffsetDateTime::now_utc() - SignedDuration::seconds(SAME_RESULT_SECONDS);
    let just_done = repo::job_search::get(pool, user_id)
        .await?
        .is_some_and(|last| last.criteria == criteria && last.searched_at > recent);
    if !just_done {
        job_search::run(pool, state.job_offers.as_ref(), user_id, &criteria, watched).await?;
    }
    drop(place);
    Ok(Json(job_search::overview(pool, user_id).await?))
}

/// `POST /api/job-search/seen` → `204` : la personne a ouvert la page.
async fn seen(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<StatusCode> {
    repo::job_search::mark_seen(&state.pool, auth_user.id()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/job-offers/{id}` : l'offre et son texte.
async fn offer(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<JobOfferDetail>> {
    Ok(Json(
        job_search::detail(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/job-offers/{id}` : écarte l'offre, ou la reprend.
async fn hide(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<JobOfferPatch>,
) -> ApiResult<Json<JobOffer>> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    repo::job_search::set_hidden(pool, user_id, id, patch.hidden).await?;
    Ok(Json(job_search::detail(pool, user_id, id).await?.offer))
}

/// `POST /api/job-offers/{id}/application` → `201` : la candidature, remplie avec
/// l'offre. `200` avec celle qui existe déjà, si l'offre est déjà suivie.
async fn track(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Response> {
    let (pool, user_id) = (&state.pool, auth_user.id());
    Ok(match job_search::track(pool, user_id, id).await? {
        Tracking::Existing(application) => {
            Json(repo::applications::get(pool, user_id, application).await?).into_response()
        }
        Tracking::New(fields) => {
            let application = repo::applications::create(pool, user_id, &fields).await?;
            (StatusCode::CREATED, Json(application)).into_response()
        }
    })
}
