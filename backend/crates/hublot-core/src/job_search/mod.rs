//! Recherche d'offres d'emploi chez un service extérieur.
//!
//! Hublot ne dépend que du trait [`OfferSource`] : changer de service ne touche
//! ni la base, ni les routes, ni l'écran.
//! - [`freehire`] : le service utilisé, et la lecture de ses réponses ;
//! - [`alternance`] : La bonne alternance, en plus pour une alternance ;
//! - [`demo`] : des offres inventées, pour le développement et les tests.
//!
//! Seuls les critères de la recherche partent vers le service : jamais le nom,
//! l'adresse e-mail ni le profil de la personne.

pub mod alternance;
mod calling;
mod contract;
pub mod demo;
pub mod domains;
pub mod freehire;
mod place;
mod reading;
mod sites;
pub mod towns;
pub mod trades;
mod words;

use async_trait::async_trait;
use chrono::NaiveDate;
use sqlx::PgPool;
use uuid::Uuid;

use crate::domain::application::ApplicationFields;
use crate::domain::enums::{
    ApplicationSource, ApplicationStatus, ContractType, JobSite, RemotePolicy,
};
use crate::domain::job_search::{
    JobCriteria, JobOffer, JobOfferDetail, JobSearch, JobSearchExport, MAX_OFFERS, cited_skills,
};
use crate::domain::similar::OfferIdentity;
use crate::error::{CoreError, CoreResult};
use crate::repo;

/// Service qui connaît des offres d'emploi.
#[async_trait]
pub trait OfferSource: Send + Sync {
    /// Offres qui répondent à ces critères : les exactes d'abord, puis les
    /// proches, chaque fois de la plus récente à la plus ancienne.
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError>;
}

/// Réponse du service.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Found {
    pub offers: Vec<FoundOffer>,
    /// Vrai s'il connaît d'autres offres, plus anciennes.
    pub truncated: bool,
    /// Vrai si une partie n'a pas répondu : il manque peut-être des offres. Relancer la
    /// même recherche n'efface alors aucune de celles déjà trouvées.
    pub partial: bool,
}

/// Le service n'a pas répondu, ou sa réponse est illisible. Le détail va dans
/// les journaux, jamais à l'écran.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct SourceError(pub String);

/// Offre trouvée, déjà nettoyée.
#[derive(Debug, Clone, PartialEq, sqlx::FromRow)]
pub struct FoundOffer {
    /// Identifiant chez le service.
    pub external_id: String,
    pub title: String,
    pub company: String,
    pub location: Option<String>,
    /// Distance de la commune cherchée, en kilomètres.
    pub distance_km: Option<i32>,
    pub contract_type: Option<ContractType>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    /// Site où l'offre a été vue, tel qu'on l'écrit.
    pub site: String,
    /// Le même site, parmi ceux que la personne peut choisir.
    pub site_key: JobSite,
    /// Le même site, pour la candidature.
    pub source: ApplicationSource,
    pub url: String,
    #[sqlx(rename = "offer_text")]
    pub text: String,
    pub posted_on: Option<NaiveDate>,
    /// Vrai si l'intitulé contient tous les mots cherchés.
    pub exact: bool,
}

impl FoundOffer {
    fn identity(&self) -> OfferIdentity {
        OfferIdentity::new(&self.company, &self.title, &self.url)
    }

    /// Vrai si les deux annonces sont le même poste, vu sur deux sites. Sur un
    /// même site, une agence publie souvent plusieurs postes au même intitulé :
    /// seul un texte identique les confond.
    pub fn is_same_job(&self, other: &Self) -> bool {
        self.external_id == other.external_id
            || (self.location == other.location
                && (self.site != other.site || self.text == other.text)
                && self.identity().is_same_posting(&other.identity()))
    }

    /// De la meilleure adresse à la moins bonne : le site de l'employeur, un site
    /// d'emploi connu, puis un site qui recopie les autres.
    fn site_rank(&self) -> u8 {
        match self.source {
            ApplicationSource::CompanySite => 0,
            _ if sites::copies_other_sites(&self.site) => 2,
            _ => 1,
        }
    }

    /// Candidature à envoyer, remplie avec l'offre.
    fn into_application(self) -> ApplicationFields {
        ApplicationFields {
            company: self.company,
            job_title: self.title,
            contract_type: self.contract_type,
            source: Some(self.source),
            offer_url: Some(self.url),
            offer_text: Some(self.text).filter(|text| !text.is_empty()),
            location: self.location,
            remote_policy: self.remote_policy,
            salary: self.salary,
            status: ApplicationStatus::Wishlist,
            applied_at: None,
            follow_up_at: None,
            notes: None,
        }
    }
}

/// Offre gardée en base.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct StoredOffer {
    pub id: Uuid,
    pub seen: bool,
    pub hidden: bool,
    #[sqlx(flatten)]
    pub found: FoundOffer,
}

/// Range les offres : sans doublon, les exactes d'abord, les plus récentes en
/// tête, et pas plus qu'on ne peut en lire.
fn arrange(mut offers: Vec<FoundOffer>) -> Vec<FoundOffer> {
    offers.sort_by_key(|offer| (!offer.exact, offer.site_rank()));
    let mut kept: Vec<FoundOffer> = Vec::with_capacity(offers.len());
    for offer in offers {
        if !kept.iter().any(|other| other.is_same_job(&offer)) {
            kept.push(offer);
        }
    }
    kept.sort_by_key(|offer| (!offer.exact, std::cmp::Reverse(offer.posted_on)));
    kept.truncate(MAX_OFFERS);
    kept
}

/// Offres à garder, et si la personne les a déjà vues. Celles qu'elle a écartées
/// ne reviennent pas, même par un autre site.
pub fn compare_with_known(
    found: Vec<FoundOffer>,
    known: &[StoredOffer],
) -> Vec<(FoundOffer, bool)> {
    found
        .into_iter()
        .filter_map(|offer| {
            let mut same = known.iter().filter(|k| k.found.is_same_job(&offer));
            let seen = same.clone().any(|k| k.seen);
            (!same.any(|k| k.hidden)).then_some((offer, seen))
        })
        .collect()
}

/// Cherche chez le service, puis garde le résultat. Si le service ne répond pas,
/// les offres trouvées avant restent.
///
/// `watched` : la personne regarde le résultat, rien n'y est donc « nouveau ».
pub async fn run(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    criteria: &JobCriteria,
    watched: bool,
) -> CoreResult<()> {
    // Une recherche enregistrée avant que Hublot connaisse les communes.
    let criteria = &towns::locate(criteria.clone());
    let found = source
        .search(criteria)
        .await
        .map_err(|err| CoreError::JobSearchUnavailable(err.0))?;
    tracing::info!(offers = found.offers.len(), "job search done");
    repo::job_search::save(pool, user_id, criteria, found, watched).await
}

/// La recherche de la personne et ses offres, sans rien demander au service.
/// L'accès est vérifié par l'appelant.
pub async fn overview(pool: &PgPool, user_id: Uuid) -> CoreResult<JobSearch> {
    let Some(last) = repo::job_search::get(pool, user_id).await? else {
        return Ok(JobSearch::never_run());
    };
    let reader = Reader::load(pool, user_id).await?;
    let stored = repo::job_search::list_visible(pool, user_id).await?;
    let items = stored.iter().map(|offer| reader.read(offer)).collect();
    Ok(JobSearch::new(last, items))
}

/// Une offre, avec son texte.
pub async fn detail(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<JobOfferDetail> {
    let stored = repo::job_search::find(pool, user_id, id).await?;
    let reader = Reader::load(pool, user_id).await?;
    Ok(JobOfferDetail {
        offer: reader.read(&stored),
        text: stored.found.text,
    })
}

/// Candidature à créer depuis une offre, ou celle qui la suit déjà.
pub enum Tracking {
    New(Box<ApplicationFields>),
    Existing(Uuid),
}

/// Prépare le suivi d'une offre.
pub async fn track(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<Tracking> {
    let stored = repo::job_search::find(pool, user_id, id).await?;
    let applications = repo::similar::identities(pool, user_id).await?;
    Ok(match tracked_by(&applications, &stored.found) {
        Some(application) => Tracking::Existing(application),
        None => Tracking::New(Box::new(stored.found.into_application())),
    })
}

/// La recherche et ses offres, textes compris (export RGPD).
pub async fn export(pool: &PgPool, user_id: Uuid) -> CoreResult<Option<JobSearchExport>> {
    let Some(last) = repo::job_search::get(pool, user_id).await? else {
        return Ok(None);
    };
    let reader = Reader::load(pool, user_id).await?;
    let stored = repo::job_search::list_visible(pool, user_id).await?;
    let offers = stored
        .into_iter()
        .map(|stored| JobOfferDetail {
            offer: reader.read(&stored),
            text: stored.found.text,
        })
        .collect();
    Ok(Some(JobSearchExport {
        criteria: last.criteria,
        searched_at: last.searched_at,
        offers,
    }))
}

/// Candidature qui suit déjà cette offre.
fn tracked_by(applications: &[(Uuid, OfferIdentity)], offer: &FoundOffer) -> Option<Uuid> {
    let wanted = offer.identity();
    applications
        .iter()
        .find(|(_, known)| known.is_same_posting(&wanted))
        .map(|(id, _)| *id)
}

/// Ce qui relie une offre à la personne : ses compétences et ses candidatures.
struct Reader {
    skills: Vec<String>,
    applications: Vec<(Uuid, OfferIdentity)>,
}

impl Reader {
    async fn load(pool: &PgPool, user_id: Uuid) -> CoreResult<Self> {
        Ok(Self {
            skills: repo::profiles::get(pool, user_id).await?.skills,
            applications: repo::similar::identities(pool, user_id).await?,
        })
    }

    fn read(&self, stored: &StoredOffer) -> JobOffer {
        let found = &stored.found;
        JobOffer {
            id: stored.id,
            title: found.title.clone(),
            company: found.company.clone(),
            location: found.location.clone(),
            distance_km: found.distance_km,
            contract_type: found.contract_type,
            remote_policy: found.remote_policy,
            salary: found.salary.clone(),
            site: found.site.clone(),
            site_key: found.site_key,
            url: found.url.clone(),
            posted_on: found.posted_on,
            exact: found.exact,
            is_new: !stored.seen,
            hidden: stored.hidden,
            skills: cited_skills(&self.skills, &found.title, &found.text),
            application_id: tracked_by(&self.applications, found),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer(id: &str, site: &str, source: ApplicationSource, day: u32) -> FoundOffer {
        FoundOffer {
            external_id: id.to_owned(),
            title: "Développeur backend (H/F)".to_owned(),
            company: "Acme".to_owned(),
            location: Some("Lyon".to_owned()),
            distance_km: None,
            contract_type: None,
            remote_policy: None,
            salary: None,
            site: site.to_owned(),
            site_key: JobSite::Other,
            source,
            url: format!("https://example.com/{id}"),
            text: format!("Texte de {id}"),
            posted_on: NaiveDate::from_ymd_opt(2026, 12, day),
            exact: true,
        }
    }

    fn ids(offers: &[FoundOffer]) -> Vec<&str> {
        offers.iter().map(|o| o.external_id.as_str()).collect()
    }

    #[test]
    fn the_same_job_on_several_sites_is_shown_once() {
        let linkedin = offer("linkedin", "LinkedIn", ApplicationSource::Linkedin, 20);
        let employer = offer(
            "employeur",
            "Site de l'employeur",
            ApplicationSource::CompanySite,
            18,
        );
        let copy = offer("copie", "WhatJobs", ApplicationSource::Other, 22);
        let kept = arrange(vec![copy, linkedin, employer]);
        assert_eq!(ids(&kept), ["employeur"]);
    }

    #[test]
    fn different_jobs_stay_apart() {
        // Une agence : deux postes au même intitulé, sur le même site.
        let first = offer("a", "HelloWork", ApplicationSource::Other, 20);
        let second = offer("b", "HelloWork", ApplicationSource::Other, 21);
        // Une autre ville, puis un autre niveau.
        let mut elsewhere = offer("c", "LinkedIn", ApplicationSource::Linkedin, 19);
        elsewhere.location = Some("Grenoble".to_owned());
        let mut senior = offer("d", "LinkedIn", ApplicationSource::Linkedin, 22);
        senior.title = "Développeur backend senior".to_owned();
        let kept = arrange(vec![first, second, elsewhere, senior]);
        assert_eq!(ids(&kept), ["d", "b", "a", "c"]);
    }

    fn stored(found: FoundOffer, seen: bool, hidden: bool) -> StoredOffer {
        StoredOffer {
            id: Uuid::new_v4(),
            seen,
            hidden,
            found,
        }
    }

    #[test]
    fn a_hidden_offer_never_comes_back() {
        let linkedin = offer("linkedin", "LinkedIn", ApplicationSource::Linkedin, 20);
        let copy = offer("copie", "HelloWork", ApplicationSource::Other, 22);
        let known = [stored(linkedin.clone(), true, true)];
        assert!(compare_with_known(vec![linkedin, copy], &known).is_empty());
    }

    #[test]
    fn an_offer_already_seen_elsewhere_is_not_new() {
        let linkedin = offer("linkedin", "LinkedIn", ApplicationSource::Linkedin, 20);
        let copy = offer("copie", "HelloWork", ApplicationSource::Other, 22);
        let mut other = offer("autre", "HelloWork", ApplicationSource::Other, 22);
        other.company = "Boréal".to_owned();
        let known = [stored(linkedin, true, false)];
        let kept = compare_with_known(vec![copy, other], &known);
        assert_eq!(
            kept.iter().map(|(_, seen)| *seen).collect::<Vec<_>>(),
            [true, false]
        );
    }

    #[test]
    fn exact_offers_come_before_close_ones_and_the_list_is_bounded() {
        let mut close = offer("proche", "LinkedIn", ApplicationSource::Linkedin, 25);
        close.title = "Développeur fullstack".to_owned();
        close.exact = false;
        let exact = offer("exacte", "LinkedIn", ApplicationSource::Linkedin, 2);
        assert_eq!(ids(&arrange(vec![close, exact])), ["exacte", "proche"]);

        let many = (0..MAX_OFFERS + 20)
            .map(|i| offer(&i.to_string(), "HelloWork", ApplicationSource::Other, 10))
            .collect();
        assert_eq!(arrange(many).len(), MAX_OFFERS);
    }
}
