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
pub(crate) mod place;
mod reading;
mod sites;
pub mod towns;
pub mod trades;
mod words;

use async_trait::async_trait;
use sqlx::PgPool;
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::domain::application::ApplicationFields;
use crate::domain::enums::{
    ApplicationSource, ApplicationStatus, ContractType, JobSite, NotificationKind, RemotePolicy,
};
use crate::domain::job_search::{
    JobCriteria, JobOffer, JobOfferDetail, JobSearch, JobSearchDetail, JobSearchExport, MAX_OFFERS,
    NewSearch, SearchChange, StoredSearch, cited_skills, search_link,
};
use crate::domain::notification::{NewNotification, Notification};
use crate::domain::similar::OfferIdentity;
use crate::error::{CoreError, CoreResult};
use crate::messages::notification as msg;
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
    pub posted_on: Option<Date>,
    /// Vrai si l'intitulé contient tous les mots cherchés.
    pub exact: bool,
}

impl FoundOffer {
    fn identity(&self) -> OfferIdentity {
        OfferIdentity::new(&self.company, &self.title, &self.url)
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
    /// Vrai si une notification l'a déjà annoncée.
    pub announced: bool,
    #[sqlx(flatten)]
    pub found: FoundOffer,
}

/// Une annonce, prête à être comparée à d'autres. Ce qui identifie son poste est
/// calculé une seule fois : un compte garde jusqu'à mille offres.
struct Posting<'a> {
    offer: &'a FoundOffer,
    identity: OfferIdentity,
}

impl<'a> Posting<'a> {
    fn new(offer: &'a FoundOffer) -> Self {
        Self {
            offer,
            identity: offer.identity(),
        }
    }

    /// Vrai si les deux annonces sont le même poste, vu sur deux sites. Sur un
    /// même site, une agence publie souvent plusieurs postes au même intitulé :
    /// seul un texte identique les confond.
    fn is_same_job(&self, other: &Self) -> bool {
        let (a, b) = (self.offer, other.offer);
        a.external_id == b.external_id
            || (a.location == b.location
                && (a.site != b.site || a.text == b.text)
                && self.identity.is_same_posting(&other.identity))
    }
}

/// Range les offres : sans doublon, les exactes d'abord, les plus récentes en
/// tête, et pas plus qu'on ne peut en lire.
fn arrange(mut offers: Vec<FoundOffer>) -> Vec<FoundOffer> {
    offers.sort_by_key(|offer| (!offer.exact, offer.site_rank()));
    let mut postings: Vec<Posting> = Vec::with_capacity(offers.len());
    for offer in &offers {
        let posting = Posting::new(offer);
        if !postings.iter().any(|other| other.is_same_job(&posting)) {
            postings.push(posting);
        }
    }
    let mut kept: Vec<FoundOffer> = postings.iter().map(|p| p.offer.clone()).collect();
    kept.sort_by_key(|offer| (!offer.exact, std::cmp::Reverse(offer.posted_on)));
    kept.truncate(MAX_OFFERS);
    kept
}

/// Offre à garder, et ce que la personne en sait déjà.
#[derive(Debug, Clone, PartialEq)]
pub struct KeptOffer {
    pub offer: FoundOffer,
    /// Vrai si le compte la connaissait déjà, d'une recherche ou d'une autre.
    pub known: bool,
    pub seen: bool,
    pub announced: bool,
}

/// Compare ce qui vient d'être trouvé aux offres du compte. Un poste déjà vu ou
/// annoncé, même par un autre site ou une autre recherche, n'est pas nouveau. Un poste
/// écarté ne revient pas.
pub fn compare_with_known(found: Vec<FoundOffer>, known: &[StoredOffer]) -> Vec<KeptOffer> {
    let known: Vec<(&StoredOffer, Posting)> = known
        .iter()
        .map(|stored| (stored, Posting::new(&stored.found)))
        .collect();
    found
        .into_iter()
        .filter_map(|offer| {
            let posting = Posting::new(&offer);
            let same: Vec<&StoredOffer> = known
                .iter()
                .filter(|(_, other)| other.is_same_job(&posting))
                .map(|(stored, _)| *stored)
                .collect();
            if same.iter().any(|stored| stored.hidden) {
                return None;
            }
            Some(KeptOffer {
                known: !same.is_empty(),
                seen: same.iter().any(|stored| stored.seen),
                announced: same.iter().any(|stored| stored.announced),
                offer,
            })
        })
        .collect()
}

/// Parmi `offers`, celles de `ids`, et le même poste gardé sous une autre annonce.
fn same_jobs(offers: &[StoredOffer], ids: &[Uuid]) -> Vec<Uuid> {
    let postings: Vec<(Uuid, Posting)> = offers
        .iter()
        .map(|stored| (stored.id, Posting::new(&stored.found)))
        .collect();
    let wanted: Vec<&Posting> = postings
        .iter()
        .filter(|(id, _)| ids.contains(id))
        .map(|(_, posting)| posting)
        .collect();
    postings
        .iter()
        .filter(|(_, posting)| wanted.iter().any(|other| other.is_same_job(posting)))
        .map(|(id, _)| *id)
        .collect()
}

/// Offre exacte que la personne n'a pas encore vue, prête à être annoncée.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct UnseenOffer {
    pub id: Uuid,
    pub title: String,
    pub company: String,
    pub distance_km: Option<i32>,
    /// Vrai si une notification l'a déjà annoncée.
    pub announced: bool,
}

/// Longueurs au-delà desquelles un téléphone coupe la notification lui-même.
const NEWS_TITLE_MAX: usize = 60;
const NEWS_COMPANY_MAX: usize = 40;

/// Notification des offres que la personne n'a pas vues dans cette recherche : leur
/// nombre, et la première en exemple. `None` si toutes ont déjà été annoncées.
///
/// Celles qui l'étaient comptent aussi : la notification remplace la précédente.
pub fn announcement(search: &StoredSearch, unseen: &[UnseenOffer]) -> Option<NewNotification> {
    let example = unseen.iter().find(|offer| !offer.announced)?;
    Some(NewNotification {
        kind: NotificationKind::NewOffers,
        title: msg::new_offers_title(unseen.len(), &search.display_name()),
        body: msg::new_offers_body(
            &reading::headline(&example.title, NEWS_TITLE_MAX),
            &reading::headline(&example.company, NEWS_COMPANY_MAX),
            example.distance_km,
            unseen.len() - 1,
        ),
        link: search_link(search.id),
        count: i32::try_from(unseen.len()).unwrap_or(i32::MAX),
    })
}

/// Demande des offres au service.
async fn ask(source: &dyn OfferSource, criteria: &JobCriteria) -> CoreResult<Found> {
    let found = source
        .search(criteria)
        .await
        .map_err(|err| CoreError::JobSearchUnavailable(err.0))?;
    tracing::info!(offers = found.offers.len(), "job search done");
    Ok(found)
}

/// Cherche une première fois, puis enregistre la recherche et ses offres. Si le service
/// ne répond pas, rien n'est enregistré.
pub async fn create(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    search: &NewSearch,
) -> CoreResult<Uuid> {
    let found = ask(source, &search.criteria).await?;
    repo::job_search::create(pool, user_id, search, found, OffsetDateTime::now_utc()).await
}

/// Change une recherche. De nouveaux critères la relancent ; si le service ne répond
/// pas, rien ne change, pas même son nom.
pub async fn change(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    id: Uuid,
    change: &SearchChange,
) -> CoreResult<()> {
    let found = match &change.criteria {
        Some(criteria) => Some(ask(source, criteria).await?),
        None => None,
    };
    repo::job_search::change(pool, user_id, id, change, found, OffsetDateTime::now_utc()).await
}

/// Relance une recherche enregistrée : ce qui arrive est nouveau. Si le service ne
/// répond pas, les offres trouvées avant restent.
///
/// `alert` : le serveur la relance de lui-même, et annonce ce qui arrive. Écrire la
/// notification est tout ce qu'il fait : l'envoyer ailleurs que dans Hublot
/// (téléphone, e-mail) se fait à partir de la table `notifications`.
pub async fn run(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    search: &StoredSearch,
    alert: bool,
    now: OffsetDateTime,
) -> CoreResult<Option<Notification>> {
    // Une recherche enregistrée avant que Hublot connaisse les communes.
    let criteria = &towns::locate(search.criteria.clone());
    let found = ask(source, criteria).await?;
    repo::job_search::renew(pool, user_id, search, criteria, found, alert, now).await
}

/// Ce qu'une recherche trouverait, sans rien garder : ni elle, ni ses offres.
pub struct Preview {
    /// Offres trouvées, et vrai pour celles que le compte connaît déjà.
    pub offers: Vec<(JobOffer, bool)>,
    /// Offres laissées de côté : la personne les a déjà écartées.
    pub dismissed: usize,
    pub truncated: bool,
    pub partial: bool,
}

/// Essaie une recherche. Aucune offre n'est écrite, ni marquée comme vue.
pub async fn preview(
    pool: &PgPool,
    source: &dyn OfferSource,
    user_id: Uuid,
    criteria: &JobCriteria,
) -> CoreResult<Preview> {
    let found = ask(source, criteria).await?;
    let total = found.offers.len();
    let known = repo::job_search::list_known(pool, user_id).await?;
    let kept = compare_with_known(found.offers, &known);
    let reader = Reader::load(pool, user_id).await?;
    Ok(Preview {
        dismissed: total - kept.len(),
        truncated: found.truncated,
        partial: found.partial,
        offers: kept
            .into_iter()
            .map(|kept| {
                let offer = StoredOffer {
                    // Elle n'est pas gardée : elle n'a pas d'identifiant dans Hublot.
                    id: Uuid::nil(),
                    seen: kept.seen,
                    hidden: false,
                    announced: kept.announced,
                    found: kept.offer,
                };
                (reader.read(&offer), kept.known)
            })
            .collect(),
    })
}

/// Offres que la personne a écartées, sans leur texte.
pub async fn dismissed(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<JobOffer>> {
    let reader = Reader::load(pool, user_id).await?;
    let offers = repo::job_search::list_dismissed(pool, user_id).await?;
    Ok(offers.iter().map(|offer| reader.read(offer)).collect())
}

/// Une recherche et ses offres, sans rien demander au service.
pub async fn detail(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<JobSearchDetail> {
    let search = repo::job_search::get(pool, user_id, id).await?;
    let reader = Reader::load(pool, user_id).await?;
    with_offers(pool, user_id, &reader, search).await
}

/// Toutes les recherches de la personne et leurs offres.
pub async fn details(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<JobSearchDetail>> {
    let reader = Reader::load(pool, user_id).await?;
    let mut details = Vec::new();
    for search in repo::job_search::list(pool, user_id).await? {
        details.push(with_offers(pool, user_id, &reader, search).await?);
    }
    Ok(details)
}

async fn with_offers(
    pool: &PgPool,
    user_id: Uuid,
    reader: &Reader,
    search: StoredSearch,
) -> CoreResult<JobSearchDetail> {
    let stored = repo::job_search::list_visible(pool, user_id, search.id).await?;
    Ok(JobSearchDetail {
        search: JobSearch::new(search),
        offers: stored.iter().map(|offer| reader.read(offer)).collect(),
    })
}

/// La personne a ouvert cette recherche : ses offres ne sont plus nouvelles, ici ni
/// dans les autres recherches, et ses notifications sont lues.
pub async fn see(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    repo::job_search::get(pool, user_id, id).await?;
    let unseen = repo::job_search::list_comparable(pool, user_id, true).await?;
    if !unseen.is_empty() {
        let shown = repo::job_search::offer_ids(pool, user_id, id).await?;
        repo::job_search::mark_seen(pool, user_id, &same_jobs(&unseen, &shown)).await?;
    }
    repo::notifications::mark_page_read(pool, user_id, &search_link(id)).await
}

/// Écarte une offre, ou la reprend, dans toutes les recherches. Le même poste, trouvé
/// ailleurs par une autre recherche, suit.
pub async fn hide(pool: &PgPool, user_id: Uuid, id: Uuid, hidden: bool) -> CoreResult<JobOffer> {
    repo::job_search::find(pool, user_id, id).await?;
    let offers = repo::job_search::list_comparable(pool, user_id, false).await?;
    repo::job_search::set_hidden(pool, user_id, &same_jobs(&offers, &[id]), hidden).await?;
    Ok(offer_detail(pool, user_id, id).await?.offer)
}

/// Une offre, avec son texte.
pub async fn offer_detail(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<JobOfferDetail> {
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

/// Les recherches et leurs offres, textes compris (export RGPD).
pub async fn export(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<JobSearchExport>> {
    let reader = Reader::load(pool, user_id).await?;
    let mut searches = Vec::new();
    for search in repo::job_search::list(pool, user_id).await? {
        let stored = repo::job_search::list_visible(pool, user_id, search.id).await?;
        searches.push(JobSearchExport {
            search: JobSearch::new(search),
            offers: stored
                .into_iter()
                .map(|stored| JobOfferDetail {
                    offer: reader.read(&stored),
                    text: stored.found.text,
                })
                .collect(),
        });
    }
    Ok(searches)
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
    use time::Month;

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
            posted_on: Date::from_calendar_date(2026, Month::December, day.try_into().unwrap())
                .ok(),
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
        elsewhere.location = Some("Rennes".to_owned());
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
            announced: false,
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
        let mut announced = stored(linkedin, true, false);
        announced.announced = true;
        let kept = compare_with_known(vec![copy, other], &[announced]);
        assert_eq!(
            kept.iter()
                .map(|kept| (kept.known, kept.seen, kept.announced))
                .collect::<Vec<_>>(),
            [(true, true, true), (false, false, false)]
        );
    }

    #[test]
    fn what_is_done_to_an_offer_follows_the_same_job_elsewhere() {
        let linkedin = offer("linkedin", "LinkedIn", ApplicationSource::Linkedin, 20);
        let copy = offer("copie", "HelloWork", ApplicationSource::Other, 22);
        let mut other = offer("autre", "HelloWork", ApplicationSource::Other, 22);
        other.company = "Boréal".to_owned();
        let offers = [linkedin, copy, other].map(|found| stored(found, false, false));
        let [linkedin, copy, other] = [offers[0].id, offers[1].id, offers[2].id];
        assert_eq!(same_jobs(&offers, &[linkedin]), [linkedin, copy]);
        assert_eq!(same_jobs(&offers, &[other]), [other]);
        assert!(same_jobs(&offers, &[]).is_empty());
    }

    #[test]
    fn a_notification_tells_what_the_person_has_not_seen() {
        let search = StoredSearch {
            id: Uuid::nil(),
            name: None,
            criteria: JobCriteria {
                query: "Comptabilité".to_owned(),
                place: None,
                town_code: None,
                radius_km: None,
                contract_type: None,
                posted_within_days: 30,
                sites: Vec::new(),
            },
            alerts: true,
            new_offers: 0,
            truncated: false,
            searched_at: Some(OffsetDateTime::now_utc()),
            created_at: OffsetDateTime::now_utc(),
        };
        let unseen = |title: &str, distance_km, announced| UnseenOffer {
            id: Uuid::new_v4(),
            title: title.to_owned(),
            company: "Acme".to_owned(),
            distance_km,
            announced,
        };
        let read = |offers: &[UnseenOffer]| {
            let new = announcement(&search, offers)?;
            assert_eq!(new.link, format!("/app/offers?search={}", Uuid::nil()));
            Some((new.title, new.body))
        };
        let old = unseen("Contrôleuse de gestion", None, true);
        let first = unseen("Comptable général (H/F)", Some(9), false);
        let here = unseen("Aide-comptable", Some(0), false);

        assert_eq!(read(&[]), None);
        assert_eq!(read(std::slice::from_ref(&old)), None, "already announced");
        assert_eq!(
            read(std::slice::from_ref(&here)),
            Some((
                "Une nouvelle offre pour « Comptabilité »".to_owned(),
                "Aide-comptable chez Acme.".to_owned()
            ))
        );
        assert_eq!(
            read(&[first.clone(), old.clone()]),
            Some((
                "2 nouvelles offres pour « Comptabilité »".to_owned(),
                "Comptable général chez Acme, à 9 km, et une autre.".to_owned()
            ))
        );
        assert_eq!(
            read(&[first, here, old]).unwrap().1,
            "Comptable général chez Acme, à 9 km, et 2 autres."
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
