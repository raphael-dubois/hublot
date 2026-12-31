//! Les alertes : deux fois par jour, le serveur relance lui-même les recherches
//! enregistrées, même quand Hublot est fermé (contrat, section 4.15).
//!
//! [`watch`] tourne en production et appelle [`pass`], qui fait un seul passage, à
//! l'heure qu'on lui donne. Les offres qui arrivent deviennent une notification, écrite
//! avec elles : ce module ne sait pas qui la lira, ni où.

use std::time::{Duration, Instant};

use hublot_core::domain::JobSearchAccess;
use hublot_core::{CoreError, CoreResult, job_search, repo};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::routes::job_search::access;
use crate::state::AppState;

/// Attente après le démarrage, pour laisser l'API répondre d'abord.
const STARTUP_PAUSE: Duration = Duration::from_secs(2 * 60);
/// Attente entre deux passages : une alerte due part dans le quart d'heure.
const BETWEEN_PASSES: Duration = Duration::from_secs(10 * 60);
/// Attente de plus, tirée au sort : tous les Hublot du monde ne frappent pas chez
/// freehire à la même seconde.
const MAX_SHIFT_SECONDS: u64 = 5 * 60;
/// Attente entre deux recherches. Le service est gratuit : il n'est jamais bousculé.
const BETWEEN_SEARCHES: Duration = Duration::from_secs(5);
/// Durée d'un passage : les recherches qui restent attendent le suivant. Le dernier de
/// la journée part à 20 h 50, et finit donc avant 21 h.
const MAX_PASS: Duration = Duration::from_secs(8 * 60);

/// Ce qu'un passage a fait.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Report {
    pub searches: usize,
    pub notifications: usize,
}

/// Relance les recherches tant que le serveur tourne. Un arrêt du serveur interrompt la
/// tâche où qu'elle en soit : rien n'est enregistré à moitié.
pub async fn watch(state: AppState) {
    let mut pause = STARTUP_PAUSE;
    loop {
        tokio::time::sleep(pause).await;
        match pass(&state, OffsetDateTime::now_utc(), BETWEEN_SEARCHES).await {
            Ok(Report { searches: 0, .. }) => {}
            Ok(Report {
                searches,
                notifications,
            }) => tracing::info!(searches, notifications, "job alerts done"),
            Err(err) => tracing::warn!(error = %err, "job alerts interrupted"),
        }
        let shift = rand::random::<u64>() % MAX_SHIFT_SECONDS;
        pause = BETWEEN_PASSES + Duration::from_secs(shift);
    }
}

/// Un passage : range ce qui est trop vieux, puis relance les recherches dues à cette
/// heure, une par une, avec une pause entre deux.
///
/// Si le service ne répond pas, le passage s'arrête là : les offres gardées ne bougent
/// pas, rien n'est annoncé, et le suivant reprendra.
pub async fn pass(state: &AppState, now: OffsetDateTime, pause: Duration) -> CoreResult<Report> {
    let pool = &state.pool;
    repo::notifications::forget_old(pool, now).await?;
    repo::job_search::forget_lost_offers(pool, None, now).await?;

    let start = Instant::now();
    let mut report = Report::default();
    for (user_id, id) in repo::job_search::list_due(pool, now).await? {
        // Relu à chaque fois : le propriétaire a pu fermer la recherche à ce compte.
        if !may_search(state, user_id).await? {
            continue;
        }
        if report.searches > 0 {
            tokio::time::sleep(pause).await;
        }
        if start.elapsed() > MAX_PASS {
            break;
        }
        match alert(state, user_id, id, now).await {
            Ok(Some(notified)) => {
                report.searches += 1;
                report.notifications += usize::from(notified);
            }
            // Supprimée depuis le début du passage, seule ou avec son compte.
            Ok(None) | Err(CoreError::NotFound) => {}
            Err(err @ CoreError::JobSearchUnavailable(_)) => {
                tracing::warn!(error = %err, "job search failed, alerts will resume later");
                repo::job_search::note_failure(pool, user_id, id, now).await?;
                break;
            }
            Err(err) => return Err(err),
        }
    }
    Ok(report)
}

/// Relance une recherche. `None` si elle n'est plus à faire : relancée par la personne
/// ou privée de son alerte depuis le début du passage. Sinon, vrai si elle a donné une
/// notification.
async fn alert(
    state: &AppState,
    user_id: Uuid,
    id: Uuid,
    now: OffsetDateTime,
) -> CoreResult<Option<bool>> {
    // La même file d'attente que les recherches des personnes.
    let _place = state.job_search_gate.enter().await?;
    let search = repo::job_search::get(&state.pool, user_id, id).await?;
    let limit = repo::job_search::alert_limit(now);
    if !search.alerts || search.searched_at.is_some_and(|at| at > limit) {
        return Ok(None);
    }
    let source = state.job_offers.as_ref();
    let notification = job_search::run(&state.pool, source, user_id, &search, true, now).await?;
    Ok(Some(notification.is_some()))
}

/// Vrai si la recherche est ouverte à ce compte (`JOB_SEARCH_ACCESS`).
async fn may_search(state: &AppState, user_id: Uuid) -> CoreResult<bool> {
    let Some(user) = repo::users::find_by_id(&state.pool, user_id).await? else {
        return Ok(false);
    };
    Ok(access(state, &user).await? == JobSearchAccess::Open)
}
