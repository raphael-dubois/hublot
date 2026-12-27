//! Les sites d'emploi : leur nom, et ceux que la personne a choisis.
//!
//! Le service connaît environ deux cents sites. Hublot en nomme une dizaine ; les
//! autres sont soit la page de recrutement d'un employeur, soit « d'autres sites ».

use crate::domain::enums::{ApplicationSource, JobSite};
use crate::job_search::reading::{capitalized, line};

/// Site où une annonce a été vue.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Site {
    pub key: JobSite,
    /// Nom, tel qu'on l'écrit.
    pub name: String,
    /// Source de la candidature qui en vient.
    pub source: ApplicationSource,
}

/// Nom d'une page propre à l'employeur, ou de l'outil de recrutement qu'il utilise.
const EMPLOYER: &str = "Site de l'employeur";

/// Sites connus : leur identifiant chez le service, leur nom, leur clé et la source
/// de la candidature.
const SITES: &[(&str, &str, JobSite, ApplicationSource)] = {
    use ApplicationSource as From;
    &[
        ("linkedin", "LinkedIn", JobSite::Linkedin, From::Linkedin),
        ("hellowork", "HelloWork", JobSite::HelloWork, From::Other),
        (
            "wttj",
            "Welcome to the Jungle",
            JobSite::WelcomeToTheJungle,
            From::WelcomeToTheJungle,
        ),
        ("cadremploi", "Cadremploi", JobSite::Cadremploi, From::Other),
        ("jobteaser", "JobTeaser", JobSite::JobTeaser, From::Other),
        ("freework", "Free-Work", JobSite::FreeWork, From::Other),
        (
            "servicepublic",
            "Choisir le service public",
            JobSite::PublicService,
            From::Other,
        ),
        ("eures", "EURES", JobSite::Eures, From::Other),
        // Un outil de recrutement que le service range avec les sites d'emploi.
        ("taleez", EMPLOYER, JobSite::Employer, From::CompanySite),
        ("indeed", "Indeed", JobSite::Other, From::Indeed),
        ("apec", "Apec", JobSite::Other, From::Other),
        (
            "efinancialcareers",
            "eFinancialCareers",
            JobSite::Other,
            From::Other,
        ),
        ("adzuna", "Adzuna", JobSite::Other, From::Other),
        ("whatjobs", "WhatJobs", JobSite::Other, From::Other),
        ("whatjobs-fr", "WhatJobs", JobSite::Other, From::Other),
        ("jobgether", "Jobgether", JobSite::Other, From::Other),
    ]
};

/// Sites qui recopient les annonces des autres : le lien direct est meilleur.
const COPIES: &[&str] = &["Adzuna", "WhatJobs", "Jobgether", "EURES"];

/// Site d'une annonce, d'après l'identifiant et le genre que le service lui donne.
pub fn read(id: &str, kind: &str) -> Site {
    if let Some((_, name, key, source)) = SITES.iter().find(|(known, ..)| *known == id) {
        return Site {
            key: *key,
            name: (*name).to_owned(),
            source: *source,
        };
    }
    if matches!(kind, "ats" | "company") {
        return Site {
            key: JobSite::Employer,
            name: EMPLOYER.to_owned(),
            source: ApplicationSource::CompanySite,
        };
    }
    // Un site inconnu garde le nom que le service lui donne : « jobroom » donne
    // « Jobroom ».
    let name = match id.trim() {
        "" => "Autre site".to_owned(),
        id => line(&capitalized(id), 60),
    };
    Site {
        key: JobSite::Other,
        name,
        source: ApplicationSource::Other,
    }
}

/// Site d'une offre de La bonne alternance : celui de son partenaire si Hublot le nomme
/// (« Hellowork »), sinon elle-même.
pub fn partner(label: &str) -> Site {
    let id = label.replace([' ', '-'], "").to_lowercase();
    let site = read(&id, "");
    if matches!(site.key, JobSite::Employer | JobSite::Other) {
        Site {
            key: JobSite::LaBonneAlternance,
            name: "La bonne alternance".to_owned(),
            source: ApplicationSource::Other,
        }
    } else {
        site
    }
}

pub fn copies_other_sites(site: &str) -> bool {
    COPIES.contains(&site)
}

/// Vrai si la personne veut ce site. Sans choix, elle les veut tous.
pub fn wanted(chosen: &[JobSite], site: JobSite) -> bool {
    chosen.is_empty() || chosen.contains(&site)
}

/// Ce choix, tel que freehire le comprend. `None` s'il ne connaît aucun de ces
/// sites : il n'y a rien à lui demander.
///
/// Il sait se limiter à une liste de sites, ou en écarter, mais pas demander « les
/// employeurs, ou LinkedIn ». Dans ce cas les autres sites connus sont écartés, et
/// Hublot retire le reste avec [`wanted`].
pub fn parameters(chosen: &[JobSite]) -> Option<Vec<(&'static str, String)>> {
    if chosen.is_empty() {
        return Some(Vec::new());
    }
    let named = |keep: bool| {
        SITES
            .iter()
            .filter(|(_, _, key, _)| chosen.contains(key) == keep)
            .map(|(id, ..)| *id)
            .collect::<Vec<_>>()
            .join(",")
    };
    let employers = chosen.contains(&JobSite::Employer);
    let others = chosen.contains(&JobSite::Other);
    if !employers && !others {
        let asked = named(true);
        return (!asked.is_empty()).then(|| vec![("source", asked)]);
    }
    let mut parameters = vec![("source_exclude", named(false))];
    if !employers {
        parameters.push(("source_type_exclude", "ats,company".to_owned()));
    }
    parameters.retain(|(_, value)| !value.is_empty());
    Some(parameters)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_site_is_named_as_people_write_it() {
        for (id, kind, key, name, source) in [
            (
                "wttj",
                "aggregator",
                JobSite::WelcomeToTheJungle,
                "Welcome to the Jungle",
                ApplicationSource::WelcomeToTheJungle,
            ),
            (
                "greenhouse",
                "ats",
                JobSite::Employer,
                "Site de l'employeur",
                ApplicationSource::CompanySite,
            ),
            (
                "taleez",
                "aggregator",
                JobSite::Employer,
                "Site de l'employeur",
                ApplicationSource::CompanySite,
            ),
            (
                "indeed",
                "aggregator",
                JobSite::Other,
                "Indeed",
                ApplicationSource::Indeed,
            ),
            (
                "jobroom",
                "aggregator",
                JobSite::Other,
                "Jobroom",
                ApplicationSource::Other,
            ),
            (
                "",
                "",
                JobSite::Other,
                "Autre site",
                ApplicationSource::Other,
            ),
        ] {
            let site = read(id, kind);
            assert_eq!(
                (site.key, site.name.as_str(), site.source),
                (key, name, source)
            );
        }
        assert!(copies_other_sites("Adzuna") && !copies_other_sites("LinkedIn"));
        assert_eq!(partner("Hellowork").key, JobSite::HelloWork);
        for own in ["offres_emploi_lba", "France Travail", "Meteojob", ""] {
            assert_eq!(partner(own).name, "La bonne alternance", "{own}");
        }
    }

    #[test]
    fn the_request_only_asks_for_the_chosen_sites() {
        let ask = |chosen: &[JobSite]| parameters(chosen).unwrap();
        assert_eq!(ask(&[]), []);
        assert_eq!(
            ask(&[JobSite::HelloWork, JobSite::Linkedin]),
            [("source", "linkedin,hellowork".to_owned())]
        );
        // Les employeurs ont chacun leur outil : ce sont les autres sites connus qui
        // sont écartés.
        let employers = ask(&[JobSite::Employer, JobSite::Linkedin]);
        let (name, excluded) = &employers[0];
        assert_eq!((employers.len(), *name), (1, "source_exclude"));
        let excluded: Vec<&str> = excluded.split(',').collect();
        assert!(excluded.contains(&"hellowork") && excluded.contains(&"adzuna"));
        assert!(!excluded.contains(&"linkedin") && !excluded.contains(&"taleez"));

        let others = ask(&[JobSite::Other]);
        assert_eq!(others[1], ("source_type_exclude", "ats,company".to_owned()));
        assert!(!others[0].1.contains("indeed"));
        // freehire ne la connaît pas.
        assert_eq!(parameters(&[JobSite::LaBonneAlternance]), None);
    }

    #[test]
    fn every_site_is_wanted_without_a_choice() {
        assert!(wanted(&[], JobSite::Eures));
        assert!(wanted(&[JobSite::Eures], JobSite::Eures));
        assert!(!wanted(&[JobSite::Eures], JobSite::Linkedin));
    }
}
