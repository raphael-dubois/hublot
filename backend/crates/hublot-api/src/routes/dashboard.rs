//! Tableau de bord et priorités du jour (contrat, section 4.10).

use axum::Json;
use axum::extract::State;
use hublot_core::domain::dashboard::{ApplicationsByStatus, Dashboard};
use hublot_core::domain::priority::{self, Priorities};
use hublot_core::domain::{ApplicationStatus, JobSearchAccess};
use hublot_core::repo;
use time::{OffsetDateTime, SignedDuration};

use crate::error::ApiResult;
use crate::extract::AuthUser;
use crate::routes::job_search;
use crate::state::AppState;

/// `GET /api/dashboard` : synthèse de l'activité de l'utilisateur.
pub async fn dashboard(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Dashboard>> {
    let user_id = auth_user.id();
    let now = OffsetDateTime::now_utc();
    let today = now.date();
    // Début de la semaine en cours : lundi 00:00 UTC.
    let monday = today - SignedDuration::days(today.weekday().number_days_from_monday().into());
    let week_start = monday.midnight().assume_utc();

    let mut by_status = ApplicationsByStatus::default();
    for (status, count) in repo::applications::count_by_status(&state.pool, user_id).await? {
        let slot = match status {
            ApplicationStatus::Wishlist => &mut by_status.wishlist,
            ApplicationStatus::Applied => &mut by_status.applied,
            ApplicationStatus::Interview => &mut by_status.interview,
            ApplicationStatus::Offer => &mut by_status.offer,
            ApplicationStatus::Rejected => &mut by_status.rejected,
            ApplicationStatus::Accepted => &mut by_status.accepted,
        };
        *slot = count;
    }

    Ok(Json(Dashboard {
        applications_by_status: by_status,
        follow_ups_due: repo::applications::follow_ups_due(&state.pool, user_id, today).await?,
        upcoming_real_interviews: repo::real_interviews::upcoming(&state.pool, user_id, today, 5)
            .await?,
        last_mock_interview: repo::mock_interviews::latest(&state.pool, user_id).await?,
        stories_count: repo::stories::count(&state.pool, user_id).await?,
        notes_this_week: repo::notes::count_created_since(&state.pool, user_id, week_start).await?,
    }))
}

/// `GET /api/priorities` : de zéro à trois actions, la plus utile d'abord.
pub async fn priorities(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<Priorities>> {
    let today = OffsetDateTime::now_utc().date();
    let open = job_search::access(&state, &auth_user.user).await? == JobSearchAccess::Open;
    let sources = repo::priorities::sources(&state.pool, auth_user.id(), today, open).await?;
    Ok(Json(Priorities {
        items: priority::choose(&sources, today),
    }))
}
