//! Faux service d'offres d'emploi : des réponses choisies, des pannes, et la mémoire de
//! ce qui lui a été demandé. Le vrai client a ses tests dans `hublot-core`.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use hublot_api::AppState;
use hublot_core::domain::job_search::JobCriteria;
use hublot_core::domain::{ApplicationSource, ContractType, JobSite, RemotePolicy};
use hublot_core::job_search::{Found, FoundOffer, OfferSource, SourceError};
use sqlx::PgPool;
use time::{Date, Month};

use super::test_config;

/// Réponse du service ; `None` : une panne.
pub type Answer = Option<Vec<FoundOffer>>;

/// Service qui donne ces réponses l'une après l'autre.
#[derive(Default)]
pub struct Script {
    answers: Mutex<VecDeque<Answer>>,
    asked: Mutex<Vec<JobCriteria>>,
}

#[async_trait]
impl OfferSource for Script {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        self.asked.lock().unwrap().push(criteria.clone());
        let answer = self.answers.lock().unwrap().pop_front();
        let offers = answer
            .expect("the service is asked more often than expected")
            .ok_or_else(|| SourceError("simulated outage".to_owned()))?;
        Ok(Found {
            truncated: offers.len() > 2,
            offers,
            ..Found::default()
        })
    }
}

impl Script {
    /// Ajoute une réponse à la suite.
    pub fn then(&self, answer: Answer) {
        self.answers.lock().unwrap().push_back(answer);
    }

    /// Mots demandés, dans l'ordre.
    pub fn asked(&self) -> Vec<String> {
        let asked = self.asked.lock().unwrap();
        asked
            .iter()
            .map(|criteria| criteria.query.clone())
            .collect()
    }

    /// Dernière demande.
    pub fn last(&self) -> JobCriteria {
        self.asked.lock().unwrap().last().unwrap().clone()
    }
}

/// État de l'API avec un service qui donne ces réponses.
pub fn state_with_offers(
    pool: PgPool,
    settings: &[(&str, &str)],
    answers: Vec<Answer>,
) -> (AppState, Arc<Script>) {
    let script = Arc::new(Script {
        answers: Mutex::new(answers.into()),
        ..Script::default()
    });
    let state = AppState::new(pool, test_config(settings)).with_offer_source(script.clone());
    (state, script)
}

/// Une offre de cette entreprise.
pub fn offer(id: &str, company: &str) -> FoundOffer {
    FoundOffer {
        external_id: id.to_owned(),
        title: "Développeuse backend".to_owned(),
        company: company.to_owned(),
        location: Some("Lyon".to_owned()),
        distance_km: Some(4),
        contract_type: Some(ContractType::Cdi),
        remote_policy: Some(RemotePolicy::Hybrid),
        salary: Some("45 000 € par an".to_owned()),
        site: "LinkedIn".to_owned(),
        site_key: JobSite::Linkedin,
        source: ApplicationSource::Linkedin,
        url: format!("https://example.com/offres/{id}"),
        text: format!("{company} cherche une personne à l'aise avec Rust."),
        posted_on: Date::from_calendar_date(2026, Month::December, 20).ok(),
        exact: true,
    }
}

/// Le même poste, vu sur un autre site.
pub fn elsewhere(id: &str, company: &str) -> FoundOffer {
    FoundOffer {
        site: "HelloWork".to_owned(),
        site_key: JobSite::HelloWork,
        source: ApplicationSource::Other,
        ..offer(id, company)
    }
}
