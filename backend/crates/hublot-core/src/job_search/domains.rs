//! Les domaines : « IT », « cybersécurité » ou « RH » ne sont pas des mots d'intitulé.
//!
//! Un développeur, un administrateur systèmes et un technicien support travaillent dans
//! l'informatique, sans que leur intitulé le dise. Quand toute la recherche est le nom
//! d'un domaine, Hublot demande donc les catégories du service, et ajoute les annonces
//! dont l'intitulé contient un mot du domaine. Toutes répondent à la recherche. Un
//! métier (« Développeur backend », « Technicien informatique ») se cherche dans
//! l'intitulé, comme avant.
//!
//! Chaque catégorie a été retenue en lisant cent vrais intitulés (décembre 2026) : au
//! moins neuf sur dix sont du domaine. `is_tech`, le filtre du service qui semble fait
//! pour l'informatique, n'en fait pas partie : il y range la haute tension, les
//! dispositifs médicaux et l'audiovisuel. Quand aucune catégorie n'est assez juste
//! (`hospitality` compte les chefs de chantier), seuls les mots servent.

use crate::domain::similar::plain_words;

/// Domaine professionnel.
#[derive(Debug, PartialEq, Eq)]
pub struct Domain {
    /// Nom, prêt à placer dans une phrase.
    pub name: &'static str,
    /// Ce que les gens écrivent, sans accent ni petit mot.
    asked: &'static [&'static str],
    /// Catégories du service.
    pub categories: &'static [&'static str],
    /// Mots cherchés en plus dans l'intitulé.
    pub words: &'static [&'static str],
}

const DOMAINS: &[Domain] = &[
    Domain {
        name: "informatique",
        asked: &[
            "it",
            "informatique",
            "tech",
            "si",
            "systemes information",
            "systeme information",
        ],
        categories: &[
            "software_engineering",
            "backend",
            "frontend",
            "fullstack",
            "mobile",
            "devops",
            "sre",
            "network_engineering",
            "system_administration",
            "it_support",
            "data_engineering",
            "data_science",
            "data_analytics",
            "ai_engineering",
            "security",
            "embedded",
            "architecture",
        ],
        words: &["informatique", "it"],
    },
    Domain {
        name: "développement informatique",
        asked: &[
            "developpement informatique",
            "developpement web",
            "developpement logiciel",
            "developpement logiciels",
            "developpement applications",
            "programmation",
        ],
        categories: &[
            "software_engineering",
            "backend",
            "frontend",
            "fullstack",
            "mobile",
        ],
        words: &[
            "développement informatique",
            "développement web",
            "développement logiciel",
        ],
    },
    Domain {
        name: "cybersécurité",
        asked: &[
            "cybersecurite",
            "cyber securite",
            "cyber",
            "cybersecurity",
            "securite informatique",
            "securite systemes information",
            "ssi",
        ],
        categories: &["security"],
        words: &["cybersécurité", "cyber", "sécurité informatique", "rssi"],
    },
    Domain {
        name: "réseaux et systèmes",
        asked: &[
            "reseau",
            "reseaux",
            "reseaux informatiques",
            "systemes reseaux",
            "reseaux systemes",
            "infrastructure",
            "infrastructures",
        ],
        categories: &["network_engineering", "system_administration"],
        // « Réseaux » seul trouverait les réseaux sociaux et l'eau potable.
        words: &[
            "systèmes réseaux",
            "administrateur réseau",
            "ingénieur réseau",
            "technicien réseau",
        ],
    },
    Domain {
        name: "data",
        asked: &[
            "data",
            "donnees",
            "big data",
            "data science",
            "analyse donnees",
            "science donnees",
        ],
        categories: &["data_engineering", "data_science", "data_analytics"],
        words: &["data"],
    },
    Domain {
        name: "intelligence artificielle",
        asked: &[
            "ia",
            "ai",
            "intelligence artificielle",
            "machine learning",
            "deep learning",
        ],
        // `ml_ai` compte trop de petites missions pour entraîner des modèles.
        categories: &["ai_engineering"],
        words: &[
            "ia",
            "intelligence artificielle",
            "machine learning",
            "deep learning",
        ],
    },
    Domain {
        name: "électronique et systèmes embarqués",
        asked: &[
            "electronique",
            "embarque",
            "systemes embarques",
            "electronique embarquee",
        ],
        categories: &["hardware", "embedded"],
        words: &["électronique", "embarqué"],
    },
    Domain {
        name: "marketing et communication",
        asked: &[
            "marketing",
            "communication",
            "marketing communication",
            "communication marketing",
        ],
        categories: &["marketing"],
        words: &["marketing", "communication"],
    },
    Domain {
        name: "ressources humaines",
        asked: &["rh", "ressources humaines"],
        categories: &["hr", "recruiting"],
        words: &["rh", "ressources humaines", "recrutement"],
    },
    Domain {
        name: "recrutement",
        asked: &["recrutement"],
        categories: &["recruiting"],
        words: &["recrutement", "talent acquisition"],
    },
    Domain {
        name: "comptabilité",
        asked: &[
            "compta",
            "comptabilite",
            "expertise comptable",
            "comptabilite gestion",
        ],
        // `finance` mêle les comptables à la banque et au patrimoine.
        categories: &[],
        words: &["comptable", "comptabilité", "compta"],
    },
    Domain {
        name: "finance et comptabilité",
        asked: &[
            "finance",
            "finances",
            "finance comptabilite",
            "comptabilite finance",
        ],
        categories: &["finance"],
        words: &["finance", "financier", "comptable"],
    },
    Domain {
        name: "droit",
        asked: &["droit", "juridique"],
        categories: &["legal"],
        words: &["juriste", "juridique", "droit"],
    },
    Domain {
        name: "logistique et transport",
        asked: &[
            "logistique",
            "transport",
            "transports",
            "supply chain",
            "logistique transport",
            "transport logistique",
        ],
        categories: &["logistics"],
        words: &["logistique", "supply chain", "transport"],
    },
    Domain {
        name: "commerce et vente",
        asked: &[
            "commerce",
            "vente",
            "ventes",
            "commerce vente",
            "vente commerce",
            "grande distribution",
        ],
        categories: &["sales", "retail"],
        words: &["commerce", "vente"],
    },
    Domain {
        name: "santé",
        asked: &["sante", "medical", "paramedical", "soin", "soins"],
        categories: &["healthcare"],
        words: &["santé", "médical", "soignant"],
    },
    Domain {
        name: "action sociale",
        asked: &[
            "social",
            "action sociale",
            "travail social",
            "medico social",
        ],
        categories: &["social_services"],
        // « Social » seul trouverait les réseaux sociaux et le droit social.
        words: &[
            "travailleur social",
            "éducateur spécialisé",
            "action sociale",
            "assistant social",
        ],
    },
    Domain {
        name: "éducation et petite enfance",
        asked: &["education", "petite enfance", "enseignement"],
        categories: &["education"],
        words: &["enseignant", "professeur", "petite enfance", "puériculture"],
    },
    Domain {
        name: "design",
        asked: &[
            "design",
            "graphisme",
            "design graphique",
            "ux",
            "ui",
            "ux ui",
            "ui ux",
            "web design",
        ],
        categories: &["design"],
        words: &["designer", "graphiste", "ux", "webdesigner"],
    },
    Domain {
        name: "administration et secrétariat",
        asked: &[
            "secretariat",
            "assistanat",
            "administratif",
            "gestion administrative",
        ],
        categories: &["administration"],
        words: &["administratif", "secrétaire", "assistant direction"],
    },
    Domain {
        name: "industrie",
        asked: &["industrie", "production", "production industrielle"],
        categories: &["manufacturing", "industrial_engineering"],
        words: &["industrie", "industriel", "industrialisation"],
    },
    Domain {
        name: "qualité, sécurité et environnement",
        asked: &[
            "qhse",
            "hse",
            "qse",
            "qualite securite environnement",
            "hygiene securite environnement",
        ],
        categories: &["occupational_safety"],
        words: &["qhse", "hse", "qse"],
    },
    Domain {
        name: "gestion de projet",
        asked: &[
            "gestion projet",
            "gestion projets",
            "management projet",
            "management projets",
        ],
        categories: &["project_management"],
        words: &["chef projet", "gestion projet"],
    },
    Domain {
        name: "bâtiment et travaux publics",
        asked: &[
            "btp",
            "batiment",
            "construction",
            "travaux publics",
            "genie civil",
            "batiment travaux publics",
        ],
        // `skilled_trades` compte autant de garages que de chantiers.
        categories: &[],
        words: &["btp", "chantier", "travaux", "bâtiment", "maçon"],
    },
    Domain {
        name: "hôtellerie et restauration",
        asked: &[
            "hotellerie",
            "restauration",
            "hotellerie restauration",
            "restauration hotellerie",
            "cuisine",
        ],
        categories: &[],
        words: &["cuisine", "cuisinier", "serveur", "restauration", "hôtel"],
    },
];

/// Mots qui ne disent ni un domaine, ni un métier : petits mots, contrat, niveau.
/// « Alternance en informatique » cherche l'informatique ; « Technicien informatique »,
/// un métier.
const SILENT_WORDS: &str = "a au aux d dans de des du en et l la le les ou pour \
    alternance alternances alternant alternante apprenti apprentie apprentissage contrat \
    professionnalisation stage stages stagiaire cdi cdd interim freelance \
    emploi emplois job jobs metier metiers offre offres poste postes domaine secteur \
    debutant junior confirme senior h f e";

/// Domaines que cette recherche nomme : un seul le plus souvent, deux pour
/// « informatique et cybersécurité ». Aucun si un seul mot dit autre chose.
pub fn read(query: &str) -> Vec<&'static Domain> {
    let plain = plain_words(query);
    let words: Vec<&str> = plain
        .split(' ')
        .filter(|word| {
            !SILENT_WORDS
                .split_whitespace()
                .any(|silent| silent == *word)
        })
        .collect();
    let mut rest = &words[..];
    let mut found: Vec<&Domain> = Vec::new();
    while !rest.is_empty() {
        // Le nom le plus long d'abord : « sécurité informatique » n'est pas
        // « informatique ».
        let longest = DOMAINS
            .iter()
            .flat_map(|domain| domain.asked.iter().map(move |name| (domain, name)))
            .map(|(domain, name)| (domain, name.split(' ').collect::<Vec<_>>()))
            .filter(|(_, name)| rest.starts_with(name))
            .max_by_key(|(_, name)| name.len());
        let Some((domain, name)) = longest else {
            return Vec::new();
        };
        if !found.contains(&domain) {
            found.push(domain);
        }
        rest = &rest[name.len()..];
    }
    found
}

/// Nom du domaine reconnu, prêt à placer dans une phrase : « informatique »,
/// « informatique et cybersécurité ».
pub fn name(query: &str) -> Option<String> {
    let names: Vec<&str> = read(query).iter().map(|domain| domain.name).collect();
    (!names.is_empty()).then(|| names.join(" et "))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn a_domain_is_the_whole_search() {
        for (query, expected) in [
            ("IT", "informatique"),
            ("it", "informatique"),
            ("Informatique", "informatique"),
            ("Alternance en informatique", "informatique"),
            ("alternant(e) cybersécurité", "cybersécurité"),
            ("Cyber-sécurité", "cybersécurité"),
            ("Sécurité informatique", "cybersécurité"),
            ("sécurité des systèmes d'information", "cybersécurité"),
            ("Systèmes et réseaux", "réseaux et systèmes"),
            ("Développement web", "développement informatique"),
            ("RH", "ressources humaines"),
            ("Stage marketing", "marketing et communication"),
            ("Compta", "comptabilité"),
            ("Offres d'emploi dans le BTP", "bâtiment et travaux publics"),
            // Deux domaines à la fois.
            (
                "Informatique et cybersécurité",
                "informatique et cybersécurité",
            ),
        ] {
            assert_eq!(name(query).as_deref(), Some(expected), "{query}");
        }
    }

    #[test]
    fn a_trade_is_not_a_domain() {
        for query in [
            "Développeur backend",
            "Technicien informatique",
            "Chef de projet informatique",
            "Consultant data",
            "Chargé de communication",
            "Assistant RH",
            "Comptable",
            "Commercial itinérant",
            "Marketing digital",
            "Alternance",
            "",
        ] {
            assert_eq!(name(query), None, "{query}");
        }
    }

    #[test]
    fn the_list_is_what_the_services_understand() {
        let mut names = HashSet::new();
        for domain in DOMAINS {
            let label = domain.name;
            assert!(names.insert(label), "{label} twice");
            for asked in domain.asked {
                assert_eq!(*asked, plain_words(asked), "{label}: {asked}");
                assert!(names.insert(asked) || asked == &label, "{asked} twice");
            }
            // Le service accepte cinq possibilités, et les mots portent parfois seuls.
            assert!((1..=5).contains(&domain.words.len()), "{label}");
        }
    }
}
