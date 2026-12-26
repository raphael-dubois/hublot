//! Offres inventées, pour le développement et les tests : ni l'un ni les autres
//! ne contactent le vrai service. Les mêmes critères donnent les mêmes offres.

use async_trait::async_trait;
use chrono::{Duration, Utc};

use crate::domain::enums::{ApplicationSource, ContractType, JobSite, RemotePolicy};
use crate::domain::job_search::JobCriteria;
use crate::domain::skill::skill_key;
use crate::job_search::place::Place;
use crate::job_search::{Found, FoundOffer, OfferSource, SourceError, arrange, reading, sites};

/// Service de démonstration.
pub struct DemoOffers;

/// Offre à compléter avec le métier et le lieu cherchés.
struct Model {
    company: &'static str,
    /// Suite de l'intitulé : « Comptable » donne « Comptable confirmé (H/F) ».
    title: &'static str,
    site: &'static str,
    site_key: JobSite,
    source: ApplicationSource,
    contract: ContractType,
    remote: Option<RemotePolicy>,
    salary: Option<&'static str>,
    tools: &'static str,
    days: i64,
    /// Distance de la commune cherchée, en kilomètres.
    distance: i32,
    exact: bool,
}

const MODELS: &[Model] = &[
    Model {
        company: "Atelier Nova",
        title: "(H/F)",
        site: "LinkedIn",
        site_key: JobSite::Linkedin,
        source: ApplicationSource::Linkedin,
        contract: ContractType::Cdi,
        remote: Some(RemotePolicy::Hybrid),
        salary: Some("42 000 à 50 000 € par an"),
        tools: "Rust, PostgreSQL et Docker",
        days: 0,
        distance: 0,
        exact: true,
    },
    Model {
        company: "Banque Horizon",
        title: "confirmé (H/F)",
        site: "HelloWork",
        site_key: JobSite::HelloWork,
        source: ApplicationSource::Other,
        contract: ContractType::Cdi,
        remote: None,
        salary: Some("38 000 à 44 000 € par an"),
        tools: "Java, SQL et la gestion de projet",
        days: 1,
        distance: 8,
        exact: true,
    },
    Model {
        company: "Maison Colibri",
        title: "- Alternance",
        site: "Welcome to the Jungle",
        site_key: JobSite::WelcomeToTheJungle,
        source: ApplicationSource::WelcomeToTheJungle,
        contract: ContractType::Apprenticeship,
        remote: Some(RemotePolicy::Onsite),
        salary: None,
        tools: "Python, Excel et Git",
        days: 3,
        distance: 14,
        exact: true,
    },
    Model {
        company: "Studio Marée",
        title: "senior (H/F)",
        site: "Site de l'employeur",
        site_key: JobSite::Employer,
        source: ApplicationSource::CompanySite,
        contract: ContractType::Cdi,
        remote: Some(RemotePolicy::Remote),
        salary: Some("55 000 à 65 000 € par an"),
        tools: "TypeScript, React et Kubernetes",
        days: 6,
        distance: 27,
        exact: true,
    },
    Model {
        company: "Coopérative du Vallon",
        title: "en CDD (H/F)",
        site: "Cadremploi",
        site_key: JobSite::Cadremploi,
        source: ApplicationSource::Other,
        contract: ContractType::Cdd,
        remote: None,
        salary: None,
        tools: "Excel et la relation client",
        days: 12,
        distance: 22,
        exact: true,
    },
    Model {
        company: "Groupe Septentrion",
        title: "polyvalent (H/F)",
        site: "LinkedIn",
        site_key: JobSite::Linkedin,
        source: ApplicationSource::Linkedin,
        contract: ContractType::Cdi,
        remote: Some(RemotePolicy::Hybrid),
        salary: None,
        tools: "Agile, Jira et Git",
        days: 2,
        distance: 5,
        exact: false,
    },
];

#[async_trait]
impl OfferSource for DemoOffers {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        let today = Utc::now().date_naive();
        let town = Place::new(criteria.place.as_deref())
            .towns()
            .first()
            .cloned()
            .unwrap_or_else(|| "Lyon".to_owned());
        let job = reading::capitalized(&reading::line(&criteria.query, 100));
        // Une offre proche ne reprend que le premier mot du métier.
        let first_word = job.split_whitespace().next().unwrap_or_default();
        let one_word = first_word == job;
        let offers = MODELS
            .iter()
            .enumerate()
            .filter(|(_, model)| model.days <= i64::from(criteria.posted_within_days))
            .filter(|(_, model)| criteria.contract_type.is_none_or(|c| c == model.contract))
            .filter(|(_, model)| criteria.radius_km.is_none_or(|km| model.distance <= km))
            .filter(|(_, model)| sites::wanted(&criteria.sites, model.site_key))
            .filter(|(_, model)| model.exact || !one_word)
            .map(|(i, model)| {
                let job = if model.exact {
                    job.as_str()
                } else {
                    first_word
                };
                let title = format!("{job} {}", model.title);
                FoundOffer {
                    external_id: format!("demo-{}-{i}", skill_key(&criteria.query)),
                    text: text(model, &title, &town),
                    title,
                    company: model.company.to_owned(),
                    location: Some(town.clone()),
                    distance_km: criteria.radius_km.map(|_| model.distance),
                    contract_type: Some(model.contract),
                    remote_policy: model.remote,
                    salary: model.salary.map(str::to_owned),
                    site: model.site.to_owned(),
                    site_key: model.site_key,
                    source: model.source,
                    url: format!("https://example.com/offres/{i}"),
                    posted_on: Some(today - Duration::days(model.days)),
                    exact: model.exact,
                }
            })
            .collect();
        Ok(Found {
            offers: arrange(offers),
            truncated: false,
        })
    }
}

fn text(model: &Model, title: &str, town: &str) -> String {
    let (company, tools) = (model.company, model.tools);
    format!(
        "{company} recherche : {title}, à {town}.\n\n\
         Vos missions\n\
         - Prendre en charge les demandes de l'équipe, du besoin à la livraison.\n\
         - Travailler avec les autres métiers pour choisir la bonne solution.\n\
         - Expliquer vos choix et partager ce que vous apprenez.\n\n\
         Votre profil\n\
         - Une première expérience réussie sur un poste semblable.\n\
         - À l'aise avec {tools}.\n\
         - Vous aimez travailler en équipe.\n\n\
         Offre de démonstration : ce poste n'existe pas."
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn criteria(query: &str) -> JobCriteria {
        JobCriteria {
            query: query.to_owned(),
            place: Some("69003 Lyon".to_owned()),
            town_code: None,
            radius_km: None,
            contract_type: None,
            posted_within_days: 30,
            sites: Vec::new(),
        }
    }

    #[tokio::test]
    async fn the_demo_answers_like_the_real_service() {
        let search = async |criteria| DemoOffers.search(&criteria).await.unwrap().offers;
        let all = search(criteria("développeur backend")).await;
        assert_eq!(all.len(), MODELS.len());
        assert_eq!(all[0].title, "Développeur backend (H/F)");
        assert_eq!(all[0].location.as_deref(), Some("Lyon"));
        assert!(!all.last().unwrap().exact, "close offers come last");
        assert_eq!(all, search(criteria("développeur backend")).await);

        let recent = JobCriteria {
            posted_within_days: 1,
            ..criteria("comptable")
        };
        assert_eq!(search(recent).await.len(), 2);
        let apprentices = JobCriteria {
            contract_type: Some(ContractType::Apprenticeship),
            ..criteria("comptable")
        };
        assert_eq!(search(apprentices).await.len(), 1);

        let near = JobCriteria {
            town_code: Some("69123".to_owned()),
            radius_km: Some(10),
            ..criteria("développeur backend")
        };
        let near = search(near).await;
        assert_eq!(near.len(), 3);
        assert!(near.iter().all(|offer| offer.distance_km <= Some(10)));
        let linkedin = JobCriteria {
            sites: vec![JobSite::Linkedin],
            ..criteria("développeur backend")
        };
        assert_eq!(search(linkedin).await.len(), 2);
    }
}
