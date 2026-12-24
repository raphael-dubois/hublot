//! Candidatures semblables : reconnaître une annonce déjà suivie, pour ne pas
//! l'enregistrer deux fois.
//!
//! Deux candidatures visent la même annonce si elles ont la même adresse, ou la
//! même entreprise et un intitulé proche. L'interface prévient sans jamais
//! empêcher d'enregistrer : la règle préfère rater un doublon douteux plutôt
//! que de déranger pour deux postes différents.

use std::collections::BTreeSet;

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::enums::{ApplicationSource, ApplicationStatus, ContractType, RemotePolicy};
use crate::domain::serde_ext::utc_seconds;
use crate::domain::skill::unaccented;

/// Nombre maximal de candidatures semblables renvoyées (contrat).
pub const MAX_SIMILAR: usize = 5;

/// Paramètres de `GET /api/applications/similar`. Un champ absent ou vide ne
/// ressemble à rien.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct SimilarQuery {
    pub company: String,
    pub job_title: String,
    pub offer_url: String,
}

/// Candidature sans ses textes longs (`ApplicationSummary` du contrat).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ApplicationSummary {
    pub id: Uuid,
    pub company: String,
    pub job_title: String,
    pub contract_type: Option<ContractType>,
    pub source: Option<ApplicationSource>,
    pub location: Option<String>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    pub status: ApplicationStatus,
    pub applied_at: Option<NaiveDate>,
    pub follow_up_at: Option<NaiveDate>,
    pub score: Option<i32>,
    pub has_offer_text: bool,
    pub analysis_todo: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Ce qui identifie une annonce, sans les différences d'écriture.
#[derive(Debug)]
pub struct OfferIdentity {
    address: Option<String>,
    company: String,
    title: BTreeSet<String>,
}

impl OfferIdentity {
    pub fn new(company: &str, job_title: &str, offer_url: &str) -> Self {
        Self {
            address: address(offer_url),
            company: company_key(company),
            title: title_words(job_title),
        }
    }

    /// Vrai si les deux annonces semblent être la même.
    pub fn matches(&self, other: &Self) -> bool {
        let same_address = self.address.is_some() && self.address == other.address;
        let same_company = !self.company.is_empty() && self.company == other.company;
        same_address || (same_company && close(&self.title, &other.title))
    }
}

/// Intitulés proches : les mêmes mots, ou tous les mots de l'un dans l'autre.
/// Dans ce cas il en faut au moins deux : « Développeur » seul ne dit pas
/// lequel.
fn close(a: &BTreeSet<String>, b: &BTreeSet<String>) -> bool {
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    !short.is_empty() && short.is_subset(long) && (short.len() == long.len() || short.len() >= 2)
}

/// Paramètres d'adresse qui suivent la personne et ne désignent pas l'annonce.
const TRACKING: &[&str] = &["trk", "trackingid", "refid", "gclid", "fbclid"];

/// Adresse comparable : sans `https://www.`, paramètres de suivi, `#…` ni barre
/// finale. `None` pour la page d'accueil d'un site, commune à toutes ses
/// annonces.
fn address(url: &str) -> Option<String> {
    let url = url.trim();
    let url = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let url = url.split('#').next().unwrap_or_default();
    let (page, query) = url.split_once('?').unwrap_or((url, ""));
    let (host, path) = page.split_once('/').unwrap_or((page, ""));
    let host = host.to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let path = path.trim_end_matches('/');
    let mut kept: Vec<&str> = query
        .split('&')
        .filter(|parameter| {
            let name = parameter.split('=').next().unwrap_or_default();
            let name = name.to_lowercase();
            !name.is_empty() && !name.starts_with("utm_") && !TRACKING.contains(&name.as_str())
        })
        .collect();
    kept.sort_unstable();
    (!path.is_empty() || !kept.is_empty()).then(|| format!("{host}/{path}?{}", kept.join("&")))
}

/// Formes juridiques, qui ne distinguent pas deux entreprises.
const LEGAL_FORMS: &[&str] = &[
    "sas", "sasu", "sarl", "sa", "eurl", "snc", "scop", "gmbh", "ltd", "inc", "llc", "groupe",
    "group",
];

/// Nom d'entreprise comparable : sans accent, espace, ponctuation ni forme
/// juridique. « L'Oréal S.A. » et « LOREAL » donnent « loreal ».
fn company_key(company: &str) -> String {
    let words = plain_words(&company.replace('.', ""));
    let name: String = words
        .split(' ')
        .filter(|word| !LEGAL_FORMS.contains(word))
        .collect();
    // Une entreprise qui s'appelle « SAS » garde son nom.
    if name.is_empty() { words } else { name }
}

/// Termes écrits en un ou deux mots selon les annonces.
const SPELLINGS: &[(&str, &str)] = &[
    ("back end", "backend"),
    ("front end", "frontend"),
    ("full stack", "fullstack"),
];

/// Mots sans effet sur le poste : articles, « CDI », et ce qui reste de
/// « (H/F) » ou de « développeur·euse » une fois découpé.
const IGNORED: &[&str] = &[
    "de", "du", "des", "d", "la", "le", "les", "l", "un", "une", "et", "en", "a", "au", "aux",
    "pour", "cdi", "cdd", "h", "f", "m", "w", "x", "nb", "e", "s", "se", "euse", "ne", "ere",
    "iere", "rice", "trice", "ve", "ive", "fe",
];

/// Mots qui décrivent le poste, sans ordre ni genre.
fn title_words(job_title: &str) -> BTreeSet<String> {
    let mut title = plain_words(job_title);
    for (apart, joined) in SPELLINGS {
        title = title.replace(apart, joined);
    }
    title
        .split(' ')
        .filter(|word| !word.is_empty() && !IGNORED.contains(word))
        .map(root)
        .collect()
}

/// Racine d'un mot : ni le féminin ni le pluriel ne changent un métier.
/// « développeuse » donne « developpeur », « technicienne » « technicien ».
fn root(word: &str) -> String {
    let word = word.strip_suffix('s').unwrap_or(word);
    for (feminine, masculine) in [("euse", "eur"), ("trice", "teur"), ("ive", "if")] {
        if let Some(start) = word.strip_suffix(feminine) {
            return format!("{start}{masculine}");
        }
    }
    let mut letters: Vec<char> = word.trim_end_matches('e').chars().collect();
    if let [.., before, last] = letters[..]
        && before == last
    {
        letters.pop();
    }
    letters.into_iter().collect()
}

/// Mots séparés par une espace : minuscules, sans accent ni ponctuation. « C++ »
/// et « C# » restent distincts.
fn plain_words(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    for c in text.chars().flat_map(char::to_lowercase) {
        match unaccented(c) {
            Some(letters) => plain.push_str(letters),
            None if c.is_alphanumeric() || matches!(c, '+' | '#') => plain.push(c),
            None => plain.push(' '),
        }
    }
    plain.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alike(a: (&str, &str), b: (&str, &str)) -> bool {
        OfferIdentity::new(a.0, a.1, "").matches(&OfferIdentity::new(b.0, b.1, ""))
    }

    #[test]
    fn the_same_job_is_recognised_under_other_spellings() {
        for (a, b) in [
            (
                "Développeur backend Rust",
                "Développeur·se Backend Rust (H/F)",
            ),
            ("Développeur backend", "Développeuse back-end"),
            ("Développeur full stack", "DEVELOPPEUR FULLSTACK F/H"),
            ("Développeur backend", "Développeur backend Rust - Lyon"),
            (
                "Alternance développeur backend",
                "Développeur backend en alternance",
            ),
            ("Chargé de communication", "Chargé(e) de communication, CDI"),
            ("Chef de projet digital", "Cheffe de projets digital"),
            ("Technicien support", "Technicien·ne support"),
            ("Directeur artistique", "Directrice artistique"),
            ("Assistant administratif", "Assistante administrative"),
            ("Comptable", "Comptable (H/F)"),
        ] {
            assert!(alike(("Acme", a), ("Acme", b)), "{a} / {b}");
            assert!(alike(("Acme", b), ("Acme", a)), "{b} / {a}");
        }
    }

    #[test]
    fn close_titles_can_be_different_jobs() {
        for (a, b) in [
            ("Développeur backend", "Développeur mobile"),
            ("Développeur backend Rust", "Développeur backend Go"),
            ("Développeur backend junior", "Développeur backend senior"),
            ("Développeur C", "Développeur C++"),
            ("Data analyst", "Data engineer"),
            ("Chef de projet digital", "Chef de projet marketing"),
            ("Stage développeur web", "Alternance développeur web"),
            // Un seul mot en commun ne suffit pas.
            ("Développeur", "Développeur mobile"),
            ("(H/F)", "(H/F)"),
            ("", ""),
        ] {
            assert!(!alike(("Acme", a), ("Acme", b)), "{a} / {b}");
        }
    }

    #[test]
    fn a_company_is_the_same_whatever_its_legal_form() {
        let job = "Développeur backend";
        for (a, b) in [
            ("Acme", "ACME SAS"),
            ("Océane Logistique", "Groupe Oceane Logistique"),
            ("L'Oréal S.A.", "LOREAL"),
            ("Sopra Steria", "SopraSteria"),
        ] {
            assert!(alike((a, job), (b, job)), "{a} / {b}");
        }
        for (a, b) in [("Acme", "Acme Santé"), ("SAS", "SARL"), ("", "")] {
            assert!(!alike((a, job), (b, job)), "{a} / {b}");
        }
    }

    #[test]
    fn the_same_address_is_enough() {
        let same = |a: &str, b: &str| {
            OfferIdentity::new("", "", a).matches(&OfferIdentity::new("Acme", "Dev", b))
        };
        for (a, b) in [
            ("https://acme.fr/jobs/42", "https://acme.fr/jobs/42/"),
            (
                "https://acme.fr/jobs/42",
                "http://www.ACME.fr/jobs/42#apply",
            ),
            (
                "https://acme.fr/jobs?id=42",
                "https://acme.fr/jobs?utm_source=mail&id=42&utm_medium=x",
            ),
            (
                "https://www.linkedin.com/jobs/view/42/?refId=a&trackingId=b",
                "https://www.linkedin.com/jobs/view/42/?trk=c",
            ),
        ] {
            assert!(same(a, b), "{a} / {b}");
        }
        for (a, b) in [
            ("https://acme.fr/jobs/42", "https://acme.fr/jobs/43"),
            ("https://acme.fr/jobs?id=42", "https://acme.fr/jobs?id=43"),
            // La page d'accueil d'un site n'est pas une annonce.
            ("https://www.linkedin.com", "https://www.linkedin.com/"),
            ("https:/", "https:/"),
            ("", ""),
        ] {
            assert!(!same(a, b), "{a} / {b}");
        }
    }
}
