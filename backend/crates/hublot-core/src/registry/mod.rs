//! Catalogue des certifications, tenu à jour par le serveur lui-même.
//!
//! - [`lists`] : les listes embarquées dans le binaire. Le catalogue est donc
//!   là dès le premier démarrage, même sans Internet ;
//! - [`download`] : le dernier export du registre, sur data.gouv.fr ;
//! - [`export`] : la lecture de cet export ;
//! - [`shortlist`] : la présélection donnée à l'IA.
//!
//! [`keep_fresh`] relie le tout. Elle ne fait confiance à rien : au moindre
//! doute, le catalogue en place reste, un avertissement est journalisé, et elle
//! réessaie le lendemain.

pub mod download;
pub mod export;
pub mod lists;
pub mod shortlist;

use std::io::Cursor;
use std::time::Duration;

use chrono::{NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;

use crate::domain::CertificationSource;
use crate::error::{CoreError, CoreResult};
use crate::repo::catalogue;

const HOUR: Duration = Duration::from_secs(60 * 60);
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// Le registre change peu : une visite par semaine suffit.
const BETWEEN_VISITS: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// Attente après le démarrage, pour laisser l'API répondre d'abord.
const STARTUP_PAUSE: Duration = Duration::from_secs(2 * 60);

/// Certification prête à entrer au catalogue.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub issuer: Option<String>,
    #[serde(deserialize_with = "lists::topics")]
    pub topics: Vec<String>,
    #[serde(default)]
    pub valid_until: Option<NaiveDate>,
    /// Nombre d'organismes habilités à y préparer.
    pub partners: i32,
    /// Page officielle ; pour une fiche du registre, elle se déduit du numéro.
    #[serde(default)]
    pub url: Option<String>,
}

impl Entry {
    /// Page officielle de la certification.
    pub fn page(&self) -> String {
        self.url.clone().unwrap_or_else(|| {
            let number = self.id.trim_start_matches("RS");
            format!("https://www.francecompetences.fr/recherche/rs/{number}/")
        })
    }
}

/// Métier du registre national, avec ses thèmes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Job {
    pub title: String,
    #[serde(deserialize_with = "lists::topics")]
    pub topics: Vec<String>,
}

/// Contenu d'une source à une date donnée.
#[derive(Debug, Clone, PartialEq)]
pub struct Extract {
    pub published_on: NaiveDate,
    pub certifications: Vec<Entry>,
    pub jobs: Vec<Job>,
}

/// Raison de garder le catalogue en place (journaux seulement).
#[derive(Debug, thiserror::Error)]
pub enum RegistryError {
    #[error("download failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("address refused: {0}")]
    Address(String),
    #[error("download larger than {0} bytes")]
    TooLarge(usize),
    #[error("unreadable listing: {0}")]
    Listing(#[from] serde_json::Error),
    #[error("unreadable archive: {0}")]
    Archive(#[from] zip::result::ZipError),
    #[error("unreadable file: {0}")]
    File(#[from] csv::Error),
    #[error("unexpected content: {0}")]
    Format(String),
    #[error("{found} certifications instead of about {known}")]
    Implausible { known: usize, found: usize },
    #[error(transparent)]
    Storage(#[from] CoreError),
}

/// Enregistre les listes embarquées, si elles sont plus récentes que la base.
/// Appelée à chaque démarrage : elle ne fait rien quand tout est à jour.
pub async fn install_embedded(pool: &PgPool) -> CoreResult<()> {
    for (source, extract) in [
        (CertificationSource::FranceCompetences, lists::registry()),
        (CertificationSource::Hublot, lists::hublot()),
    ] {
        if catalogue::store(pool, source, &extract).await? {
            tracing::info!(%source, published_on = %extract.published_on, "embedded certifications installed");
        }
    }
    Ok(())
}

/// Tient le registre à jour, tant que le serveur tourne. Un arrêt du serveur
/// interrompt la tâche où qu'elle en soit : rien n'est enregistré à moitié.
pub async fn keep_fresh(pool: PgPool) {
    let mut pause = STARTUP_PAUSE;
    loop {
        tokio::time::sleep(pause).await;
        pause = visit_if_due(&pool).await.unwrap_or_else(|err| {
            tracing::warn!(error = %err, "certification registry: database unavailable");
            HOUR
        });
    }
}

/// Visite le registre si le moment est venu ; renvoie l'attente avant de
/// revenir voir. La date de la prochaine visite est en base : redémarrer le
/// serveur dix fois ne fait pas dix téléchargements.
async fn visit_if_due(pool: &PgPool) -> CoreResult<Duration> {
    let due = catalogue::next_check(pool).await?;
    if let Ok(left) = (due - Utc::now()).to_std() {
        // Un jour au plus : l'horloge d'un Raspberry Pi peut se corriger après
        // le démarrage.
        return Ok(left.min(DAY));
    }
    let pause = match visit().await {
        Ok(extract) => match apply(pool, &extract).await {
            Ok(changed) => {
                let (published_on, count) = (extract.published_on, extract.certifications.len());
                tracing::info!(%published_on, count, changed, "certification registry checked");
                BETWEEN_VISITS
            }
            Err(err) => keep_catalogue(&err),
        },
        Err(err) => keep_catalogue(&err),
    };
    catalogue::plan_check(pool, Utc::now() + pause).await?;
    Ok(pause.min(DAY))
}

fn keep_catalogue(err: &RegistryError) -> Duration {
    tracing::warn!(error = %err, "certification registry not updated, keeping the current one");
    DAY
}

/// Télécharge et lit le dernier export. La lecture occupe un cœur quelques
/// secondes : elle se fait hors de la boucle asynchrone qui sert les requêtes.
pub async fn visit() -> Result<Extract, RegistryError> {
    let archive = download::latest_export().await?;
    tokio::task::spawn_blocking(move || export::read(Cursor::new(archive)))
        .await
        .map_err(|err| RegistryError::Format(format!("reading stopped: {err}")))?
}

/// Remplace le registre en base, si le nombre de fiches est plausible. Faux si
/// la base était déjà aussi récente.
pub async fn apply(pool: &PgPool, extract: &Extract) -> Result<bool, RegistryError> {
    let source = CertificationSource::FranceCompetences;
    let known = catalogue::count_valid(pool, source).await?;
    let found = extract.certifications.len();
    if !is_plausible(known, found) {
        return Err(RegistryError::Implausible { known, found });
    }
    Ok(catalogue::store(pool, source, extract).await?)
}

/// Le registre bouge de quelques pour cent d'une semaine à l'autre, un peu plus
/// au 1er janvier. Un tiers de moins, ou moitié plus, annonce un export abîmé.
fn is_plausible(known: usize, found: usize) -> bool {
    found * 3 >= known * 2 && found * 2 <= known.max(2_000) * 3
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_reasonable_change_is_plausible() {
        assert!(is_plausible(1_582, 1_582));
        assert!(is_plausible(1_582, 1_455), "127 expired on 31 December");
        assert!(is_plausible(1_582, 2_100));
        assert!(!is_plausible(1_582, 900));
        assert!(!is_plausible(1_582, 0));
        assert!(!is_plausible(1_582, 40_000));
        // Base vide : premier remplissage.
        assert!(is_plausible(0, 1_400));
    }

    #[test]
    fn the_official_page_comes_from_the_number() {
        let entry = &lists::registry().certifications[0];
        let number = entry.id.trim_start_matches("RS");
        assert_eq!(
            entry.page(),
            format!("https://www.francecompetences.fr/recherche/rs/{number}/")
        );
    }
}
