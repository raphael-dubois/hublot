//! Recherche d'offres d'emploi (contrat, section 4.15) : ce que la personne
//! cherche, et les offres gardées pour elle.
//!
//! La recherche elle-même est dans [`crate::job_search`].

use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::enums::{ContractType, JobSearchAccess, RemotePolicy};
use crate::domain::serde_ext::{utc_seconds, utc_seconds_opt};
use crate::domain::skill::unaccented;
use crate::domain::validate::{optional_text, required_text};
use crate::error::{CoreResult, Validator};
use crate::messages::field as msg;

/// Offres gardées au plus pour une personne : au-delà, personne ne les lit.
pub const MAX_OFFERS: usize = 100;
/// Longueur maximale du texte gardé pour une offre.
pub const OFFER_TEXT_MAX: usize = 20_000;
/// Ancienneté des offres, en jours : les choix proposés à l'écran.
pub const POSTED_WITHIN_DAYS: [i32; 3] = [1, 7, 30];
const QUERY_MAX: usize = 120;
const PLACE_MAX: usize = 80;
/// Après une demi-journée, Hublot cherche de nouveau quand la personne revient.
const FRESH_HOURS: i64 = 12;

/// Ce que la personne cherche.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, sqlx::FromRow)]
pub struct JobCriteria {
    /// Métier ou mots de l'intitulé.
    pub query: String,
    /// Ville, région ou « télétravail » ; `None` : toute la France.
    pub place: Option<String>,
    pub contract_type: Option<ContractType>,
    pub posted_within_days: i32,
}

/// Dernière recherche de la personne.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct LastSearch {
    #[sqlx(flatten)]
    pub criteria: JobCriteria,
    /// Vrai si le service en connaît plus que Hublot n'en garde.
    pub truncated: bool,
    pub searched_at: OffsetDateTime,
}

/// Corps de `PUT /api/job-search`.
#[derive(Debug, Deserialize)]
pub struct JobCriteriaInput {
    pub query: Option<String>,
    #[serde(default)]
    pub place: Option<String>,
    #[serde(default)]
    pub contract_type: Option<ContractType>,
    #[serde(default)]
    pub posted_within_days: Option<i32>,
}

impl JobCriteriaInput {
    /// Vérifie la saisie. Sans précision, les offres du dernier mois.
    pub fn validate(self) -> CoreResult<JobCriteria> {
        let mut v = Validator::new();
        let query = required_text(&mut v, "query", self.query, QUERY_MAX);
        // « ??? » ne cherche rien.
        v.check(
            query.chars().any(char::is_alphanumeric),
            "query",
            msg::REQUIRED,
        );
        let days = self.posted_within_days.unwrap_or(30);
        v.check(
            POSTED_WITHIN_DAYS.contains(&days),
            "posted_within_days",
            msg::INVALID_VALUE,
        );
        let criteria = JobCriteria {
            query,
            place: optional_text(&mut v, "place", self.place, PLACE_MAX),
            contract_type: self.contract_type,
            posted_within_days: days,
        };
        v.finish()?;
        Ok(criteria)
    }
}

/// Offre gardée pour la personne (`JobOffer` du contrat), sans son texte.
#[derive(Debug, Clone, Serialize)]
pub struct JobOffer {
    pub id: Uuid,
    pub title: String,
    pub company: String,
    pub location: Option<String>,
    pub contract_type: Option<ContractType>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    /// Site où l'offre a été vue, tel qu'on l'écrit : « LinkedIn ».
    pub site: String,
    pub url: String,
    pub posted_on: Option<Date>,
    /// Faux pour une offre proche, dont l'intitulé ne dit pas tous les mots.
    pub exact: bool,
    /// Vrai tant que la personne n'a pas ouvert la page depuis son arrivée.
    pub is_new: bool,
    pub hidden: bool,
    /// Compétences du profil que l'offre cite.
    pub skills: Vec<String>,
    /// Candidature qui la suit déjà.
    pub application_id: Option<Uuid>,
}

/// La même offre, avec son texte (`GET /api/job-offers/{id}`).
#[derive(Debug, Clone, Serialize)]
pub struct JobOfferDetail {
    #[serde(flatten)]
    pub offer: JobOffer,
    pub text: String,
}

/// Corps de `PATCH /api/job-offers/{id}` : écarter une offre, ou la reprendre.
#[derive(Debug, Deserialize)]
pub struct JobOfferPatch {
    pub hidden: bool,
}

/// La recherche de la personne et ses offres (`JobSearch` du contrat).
#[derive(Debug, Clone, Serialize)]
pub struct JobSearch {
    pub access: JobSearchAccess,
    pub criteria: Option<JobCriteria>,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub searched_at: Option<OffsetDateTime>,
    /// Vrai quand il est temps de chercher de nouveau.
    pub refresh_due: bool,
    /// Vrai s'il existe d'autres offres, plus anciennes, que Hublot ne garde pas.
    pub truncated: bool,
    pub items: Vec<JobOffer>,
    pub total: usize,
}

impl JobSearch {
    pub fn new(last: LastSearch, items: Vec<JobOffer>) -> Self {
        Self {
            access: JobSearchAccess::Open,
            criteria: Some(last.criteria),
            searched_at: Some(last.searched_at),
            refresh_due: is_stale(last.searched_at, OffsetDateTime::now_utc()),
            truncated: last.truncated,
            total: items.len(),
            items,
        }
    }

    /// La personne n'a encore rien cherché.
    pub fn never_run() -> Self {
        Self::closed(JobSearchAccess::Open)
    }

    /// Rien à montrer à ce compte.
    pub fn closed(access: JobSearchAccess) -> Self {
        Self {
            access,
            criteria: None,
            searched_at: None,
            refresh_due: false,
            truncated: false,
            items: Vec::new(),
            total: 0,
        }
    }
}

/// La recherche dans l'export du compte.
#[derive(Debug, Clone, Serialize)]
pub struct JobSearchExport {
    #[serde(flatten)]
    pub criteria: JobCriteria,
    #[serde(serialize_with = "utc_seconds")]
    pub searched_at: OffsetDateTime,
    pub offers: Vec<JobOfferDetail>,
}

/// Vrai si la dernière recherche date trop.
pub fn is_stale(searched_at: OffsetDateTime, now: OffsetDateTime) -> bool {
    now - searched_at >= SignedDuration::hours(FRESH_HOURS)
}

/// Compétences du profil écrites en toutes lettres dans une offre, dans l'ordre
/// du profil. Une lettre seule (« C », « R ») se confond avec « c'est » : elle
/// est ignorée.
pub fn cited_skills(profile: &[String], title: &str, text: &str) -> Vec<String> {
    let offer = format!(" {} {} ", spaced(title), spaced(text));
    profile
        .iter()
        .filter(|skill| {
            let words = spaced(skill);
            words.chars().count() > 1 && offer.contains(&format!(" {words} "))
        })
        .cloned()
        .collect()
}

/// Minuscules sans accent, mots séparés par une espace. « C++ », « C# » et
/// « Node.js » restent entiers ; le point qui finit une phrase disparaît.
fn spaced(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    for c in text.chars().flat_map(char::to_lowercase) {
        match unaccented(c) {
            Some(letters) => plain.push_str(letters),
            None if c.is_alphanumeric() || matches!(c, '+' | '#' | '.') => plain.push(c),
            None => plain.push(' '),
        }
    }
    plain
        .split_whitespace()
        .map(|word| word.trim_end_matches('.'))
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(value: serde_json::Value) -> JobCriteriaInput {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn a_search_needs_words_and_known_days() {
        let criteria = input(serde_json::json!({ "query": "  Développeur ", "place": " " }))
            .validate()
            .unwrap();
        assert_eq!(criteria.query, "Développeur");
        assert_eq!(criteria.place, None);
        assert_eq!(criteria.posted_within_days, 30);

        for (body, field) in [
            (serde_json::json!({}), "query"),
            (serde_json::json!({ "query": "???" }), "query"),
            (serde_json::json!({ "query": "a".repeat(121) }), "query"),
            (
                serde_json::json!({ "query": "dev", "place": "a".repeat(81) }),
                "place",
            ),
            (
                serde_json::json!({ "query": "dev", "posted_within_days": 3 }),
                "posted_within_days",
            ),
        ] {
            let err = input(body).validate().unwrap_err();
            assert!(err.details().unwrap().contains_key(field), "{field}");
        }
    }

    #[test]
    fn a_search_is_stale_after_half_a_day() {
        let now = OffsetDateTime::now_utc();
        assert!(!is_stale(now - SignedDuration::hours(11), now));
        assert!(is_stale(now - SignedDuration::hours(12), now));
    }

    #[test]
    fn cited_skills_are_whole_words_of_the_offer() {
        let profile: Vec<String> = [
            "Rust",
            "C",
            "C++",
            "Node.js",
            "Gestion de projet",
            "Java",
            "SQL",
        ]
        .map(str::to_owned)
        .to_vec();
        let text = "C'est un poste Rust, C++ et Node.js.\nGESTION DE PROJET agile, JavaScript.";
        assert_eq!(
            cited_skills(&profile, "Développeur PostgreSQL / SQL", text),
            ["Rust", "C++", "Node.js", "Gestion de projet", "SQL"]
        );
        assert!(cited_skills(&[], "Rust", "Rust").is_empty());
    }
}
