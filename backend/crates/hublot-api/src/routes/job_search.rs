//! Recherche d'offres d'emploi (contrat, section 4.15).

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
<<<<<<< HEAD
=======
use chrono::{DateTime, Duration, Utc};
>>>>>>> origin/main
use hublot_core::domain::JobSearchAccess;
use hublot_core::domain::job_search::{
    JobOffer, JobOfferDetail, JobOfferPatch, JobSearch, JobSearchDetail, JobSearchInput,
    JobSearches,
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
        .route("/api/job-searches", get(list).post(create))
        .route(
            "/api/job-searches/{id}",
            get(detail).patch(update).delete(remove),
        )
        .route("/api/job-searches/{id}/refresh", post(refresh))
        .route("/api/job-searches/{id}/seen", post(seen))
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

/// Une recherche plus récente que ce moment vient de répondre.
fn recent() -> DateTime<Utc> {
    Utc::now() - Duration::seconds(SAME_RESULT_SECONDS)
}

/// `GET /api/job-searches` : les recherches enregistrées, sans rien demander au
/// service. Un compte sans accès n'en voit aucune.
async fn list(State(state): State<AppState>, auth_user: AuthUser) -> ApiResult<Json<JobSearches>> {
    let access = access(&state, &auth_user.user).await?;
    let stored = match access {
        JobSearchAccess::Open => repo::job_search::list(&state.pool, auth_user.id()).await?,
        JobSearchAccess::Reserved | JobSearchAccess::Off => Vec::new(),
    };
    Ok(Json(JobSearches {
        access,
        la_bonne_alternance: state.config.la_bonne_alternance(),
        total: stored.len(),
        items: stored.into_iter().map(JobSearch::new).collect(),
    }))
}

/// `POST /api/job-searches` → `201` : cherche, puis enregistre la recherche.
async fn create(
    State(state): State<AppState>,
    auth_user: AuthUser,
    JsonBody(input): JsonBody<JobSearchInput>,
) -> ApiResult<(StatusCode, Json<JobSearchDetail>)> {
    ensure_open(&state, &auth_user.user).await?;
    let new = input.create()?;
    let (pool, user_id) = (&state.pool, auth_user.id());
    // Les recherches sont relues une fois la place obtenue : un double clic a
    // peut-être déjà enregistré celle-ci pendant l'attente.
    let place = state.job_search_gate.enter().await?;
<<<<<<< HEAD
    let recent = OffsetDateTime::now_utc() - SignedDuration::seconds(SAME_RESULT_SECONDS);
    let just_done = repo::job_search::get(pool, user_id)
        .await?
        .is_some_and(|last| last.criteria == criteria && last.searched_at > recent);
    if !just_done {
        job_search::run(pool, state.job_offers.as_ref(), user_id, &criteria, watched).await?;
=======
    let known = repo::job_search::list(pool, user_id).await?;
    let same = known.iter().find(|search| {
        search.criteria == new.criteria && search.name == new.name && search.searched_at > recent()
    });
    let id = match same {
        Some(search) => search.id,
        None => {
            repo::job_search::ensure_room(known.len())?;
            job_search::create(pool, state.job_offers.as_ref(), user_id, &new).await?
        }
    };
    drop(place);
    Ok((
        StatusCode::CREATED,
        Json(job_search::detail(pool, user_id, id).await?),
    ))
}

/// `GET /api/job-searches/{id}` : les offres gardées, sans rien demander au service.
async fn detail(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<JobSearchDetail>> {
    ensure_open(&state, &auth_user.user).await?;
    Ok(Json(
        job_search::detail(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/job-searches/{id}` : de nouveaux critères relancent la recherche, un nom
/// ou une alerte non.
async fn update(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(input): JsonBody<JobSearchInput>,
) -> ApiResult<Json<JobSearchDetail>> {
    ensure_open(&state, &auth_user.user).await?;
    let (pool, user_id) = (&state.pool, auth_user.id());
    let change = input.change(&repo::job_search::get(pool, user_id, id).await?)?;
    let place = match change.criteria {
        Some(_) => Some(state.job_search_gate.enter().await?),
        None => None,
    };
    job_search::change(pool, state.job_offers.as_ref(), user_id, id, &change).await?;
    drop(place);
    Ok(Json(job_search::detail(pool, user_id, id).await?))
}

/// `DELETE /api/job-searches/{id}` → `204`.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    repo::job_search::delete(&state.pool, auth_user.id(), id, Utc::now()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/job-searches/{id}/refresh` : cherche de nouveau avec les mêmes critères,
/// sauf si la recherche vient de répondre.
async fn refresh(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<JobSearchDetail>> {
    ensure_open(&state, &auth_user.user).await?;
    let (pool, user_id) = (&state.pool, auth_user.id());
    repo::job_search::get(pool, user_id, id).await?;
    // Relue une fois la place obtenue : un autre onglet a peut-être déjà posé la même
    // question pendant l'attente.
    let place = state.job_search_gate.enter().await?;
    let search = repo::job_search::get(pool, user_id, id).await?;
    if search.searched_at <= recent() {
        let source = state.job_offers.as_ref();
        job_search::run(pool, source, user_id, &search, false, Utc::now()).await?;
>>>>>>> origin/main
    }
    drop(place);
    Ok(Json(job_search::detail(pool, user_id, id).await?))
}

/// `POST /api/job-searches/{id}/seen` → `204` : la personne a ouvert cette recherche.
async fn seen(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<StatusCode> {
    job_search::see(&state.pool, auth_user.id(), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/job-offers/{id}` : l'offre et son texte.
async fn offer(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
) -> ApiResult<Json<JobOfferDetail>> {
    Ok(Json(
        job_search::offer_detail(&state.pool, auth_user.id(), id).await?,
    ))
}

/// `PATCH /api/job-offers/{id}` : écarte l'offre de toutes les recherches, ou la
/// reprend.
async fn hide(
    State(state): State<AppState>,
    auth_user: AuthUser,
    ResourceId(id): ResourceId,
    JsonBody(patch): JsonBody<JobOfferPatch>,
) -> ApiResult<Json<JobOffer>> {
    Ok(Json(
        job_search::hide(&state.pool, auth_user.id(), id, patch.hidden).await?,
    ))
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
