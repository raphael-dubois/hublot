//! Le facteur : il porte hors de Hublot les notifications qui n'en sont pas encore
//! sorties, sur les téléphones et dans l'e-mail du matin (contrat, section 4.17).
//!
//! [`watch`] tourne en production et appelle [`pass`], qui fait un seul passage, à
//! l'heure qu'on lui donne. Il ne sait pas qui a écrit les notifications : la recherche
//! de fond aujourd'hui, d'autres fonctions demain.
//!
//! Chaque envoi est noté **avant** de partir, puis effacé s'il échoue. Dans l'autre
//! sens, une base qui n'accepte plus d'écrire (disque plein) ferait repartir le même
//! message à chaque passage.

use std::time::Duration;

use chrono::{DateTime, Utc};
use hublot_core::domain::notification::News;
use hublot_core::mail::letters;
use hublot_core::push::Message;
use hublot_core::push::service::Delivery;
use hublot_core::{CoreResult, repo};
use uuid::Uuid;

use crate::state::AppState;

/// Attente entre deux passages : une notification part dans la minute.
const BETWEEN_PASSES: Duration = Duration::from_secs(60);

/// Ce qu'un passage a porté.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Report {
    pub pushes: usize,
    pub mails: usize,
}

/// Fait sa tournée tant que le serveur tourne.
pub async fn watch(state: AppState) {
    loop {
        tokio::time::sleep(BETWEEN_PASSES).await;
        match pass(&state, Utc::now()).await {
            Ok(Report {
                pushes: 0,
                mails: 0,
            }) => {}
            Ok(Report { pushes, mails }) => tracing::info!(pushes, mails, "alerts delivered"),
            Err(err) => tracing::warn!(error = %err, "alert delivery interrupted"),
        }
    }
}

/// Un passage : les téléphones d'abord, puis les e-mails du matin.
pub async fn pass(state: &AppState, now: DateTime<Utc>) -> CoreResult<Report> {
    let mut report = Report::default();
    for news in repo::notifications::list_to_push(&state.pool, now).await? {
        report.pushes += push(state, &news, now).await?;
    }
    if let Some(mailer) = &state.mailer {
        for (user_id, address) in repo::email_alerts::list_due(&state.pool, now).await? {
            let news = repo::notifications::list_to_mail(&state.pool, user_id).await?;
            let mail = letters::morning(&address, &news, &state.config.frontend_url);
            repo::email_alerts::note_sending(&state.pool, user_id, now).await?;
            match mailer.send(&mail).await {
                Ok(()) => {
                    let ids: Vec<Uuid> = news.iter().map(|item| item.id).collect();
                    repo::notifications::note_mail(&state.pool, user_id, &ids, now).await?;
                    repo::email_alerts::note_success(&state.pool, user_id).await?;
                    report.mails += 1;
                }
                Err(err) => {
                    tracing::warn!(error = %err, "morning mail not sent, it will be tried again");
                    repo::email_alerts::note_failure(&state.pool, user_id, now).await?;
                }
            }
        }
    }
    Ok(report)
}

/// Porte une nouvelle sur les téléphones de la personne, et rend le nombre d'appareils
/// joints. Si aucun ne l'est à cause d'une panne, elle repartira plus tard ; un seul
/// suffit pour que la personne soit prévenue.
async fn push(state: &AppState, news: &News, now: DateTime<Utc>) -> CoreResult<usize> {
    let pool = &state.pool;
    let devices = repo::push::list_ready(pool, news.user_id, news.created_at, now).await?;
    // En pause depuis la nouvelle précédente : celle-ci attendra avec elle.
    if devices.is_empty() {
        return Ok(0);
    }
    let message = Message {
        title: news.title.clone(),
        body: news.body.clone(),
        link: news.link.clone(),
    };
    repo::notifications::note_push(pool, news.user_id, news.id, Some(now)).await?;
    let (mut reached, mut failed) = (0, false);
    for device in devices {
        match state
            .pusher
            .send(pool, &device.address, &message, now)
            .await?
        {
            Delivery::Accepted => {
                reached += 1;
                repo::push::note_success(pool, device.id).await?;
            }
            Delivery::DeviceGone => repo::push::forget(pool, device.id).await?,
            Delivery::Failed(reason) => {
                tracing::warn!(%reason, "notification not sent, the device will be tried again");
                failed = true;
                repo::push::note_failure(pool, device.id, now).await?;
            }
        }
    }
    if failed && reached == 0 {
        repo::notifications::note_push(pool, news.user_id, news.id, None).await?;
    }
    Ok(reached)
}
