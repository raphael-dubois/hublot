//! Recherche d'offres d'emploi (contrat, section 4.15) : ce que la personne
//! cherche, les recherches qu'elle enregistre, et les offres gardées pour elle.
//!
//! La recherche elle-même est dans [`crate::job_search`].

use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::enums::{ContractType, JobSearchAccess, JobSite, RemotePolicy};
use crate::domain::serde_ext::{double_option, utc_seconds, utc_seconds_opt};
use crate::domain::similar::plain_words;
use crate::domain::skill::unaccented;
use crate::domain::validate::{optional_text, required_text};
use crate::error::{CoreError, CoreResult, Validator};
use crate::job_search::{domains, towns};
use crate::messages::field as msg;

/// Recherches enregistrées au plus par compte.
pub const MAX_SEARCHES: usize = 10;
/// Offres gardées au plus par recherche : au-delà, personne ne les lit.
pub const MAX_OFFERS: usize = 100;
/// Longueur maximale du texte gardé pour une offre.
pub const OFFER_TEXT_MAX: usize = 20_000;
/// Ancienneté des offres, en jours : les choix proposés à l'écran.
pub const POSTED_WITHIN_DAYS: [i32; 3] = [1, 7, 30];
/// Distances autour d'une commune, en kilomètres : les choix proposés à l'écran.
/// Zéro : la commune seulement.
pub const RADII_KM: [i32; 6] = [0, 10, 20, 30, 50, 100];
/// Distance prise quand la personne ne choisit qu'une commune.
pub(crate) const DEFAULT_RADIUS_KM: i32 = 30;
pub(crate) const QUERY_MAX: usize = 120;
pub(crate) const PLACE_MAX: usize = 80;
/// Longueur maximale du nom d'une recherche : il s'affiche dans un bouton.
const NAME_MAX: usize = 60;
/// Après une demi-journée, une recherche est à refaire.
const FRESH_HOURS: i64 = 12;

/// Ce que la personne cherche.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, sqlx::FromRow)]
pub struct JobCriteria {
    /// Métier ou mots de l'intitulé.
    pub query: String,
    /// Lieu tel qu'il s'affiche ; `None` : toute la France. Sans `town_code`, un
    /// texte libre : une région, plusieurs villes, « télétravail ».
    pub place: Option<String>,
    /// Code INSEE de la commune autour de laquelle chercher.
    pub town_code: Option<String>,
    /// Distance autour d'elle ; `None` sans commune.
    pub radius_km: Option<i32>,
    pub contract_type: Option<ContractType>,
    pub posted_within_days: i32,
    /// Sites choisis ; aucun : tous les sites.
    pub sites: Vec<JobSite>,
}

impl JobCriteria {
    /// Vrai si les deux recherches posent la même question : ni les majuscules ni les
    /// accents ne changent la réponse.
    pub fn asks_the_same(&self, other: &Self) -> bool {
        let place = |criteria: &Self| match &criteria.town_code {
            Some(code) => code.clone(),
            None => plain_words(criteria.place.as_deref().unwrap_or_default()),
        };
        plain_words(&self.query) == plain_words(&other.query)
            && place(self) == place(other)
            && self.radius_km == other.radius_km
            && self.contract_type == other.contract_type
            && self.posted_within_days == other.posted_within_days
            && self.sites == other.sites
    }
}

/// Langages dont le nom tient en une lettre.
const ONE_LETTER_LANGUAGES: [&str; 2] = ["c", "r"];

/// Vrai pour un mot d'une seule lettre qui ne dit aucun métier : « n » trouve n'importe
/// quoi. « C » et « R » sont des langages, « C++ » et « F# » ont plus d'un signe.
pub fn is_too_short(query: &str) -> bool {
    let word = plain_words(query);
    word.chars().count() == 1 && !ONE_LETTER_LANGUAGES.contains(&word.as_str())
}

/// Recherche enregistrée, telle qu'elle est en base.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct StoredSearch {
    pub id: Uuid,
    /// Nom choisi par la personne. Sans lui, la recherche porte ses mots.
    pub name: Option<String>,
    #[sqlx(flatten)]
    pub criteria: JobCriteria,
    /// Vrai si le serveur la relance deux fois par jour.
    pub alerts: bool,
    /// Offres exactes que la personne n'a pas encore vues.
    pub new_offers: i64,
    /// Vrai si le service en connaît plus que Hublot n'en garde.
    pub truncated: bool,
    /// Dernière réponse du service. `None` : il n'a pas encore répondu à ces critères,
    /// et les offres gardées sont celles d'avant.
    pub searched_at: Option<OffsetDateTime>,
    pub created_at: OffsetDateTime,
}

impl StoredSearch {
    /// Nom à afficher.
    pub fn display_name(&self) -> String {
        match &self.name {
            Some(name) => name.clone(),
            None => self.criteria.query.chars().take(NAME_MAX).collect(),
        }
    }
}

/// Corps de `POST` et de `PATCH /api/job-searches` : seuls les mots cherchés sont
/// obligatoires, à la création. Ensuite, un champ absent ne change pas.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct JobSearchInput {
    pub query: Option<String>,
    #[serde(deserialize_with = "double_option")]
    pub place: Option<Option<String>>,
    #[serde(deserialize_with = "double_option")]
    pub town_code: Option<Option<String>>,
    #[serde(deserialize_with = "double_option")]
    pub radius_km: Option<Option<i32>>,
    #[serde(deserialize_with = "double_option")]
    pub contract_type: Option<Option<ContractType>>,
    pub posted_within_days: Option<i32>,
    pub sites: Option<Vec<JobSite>>,
    #[serde(deserialize_with = "double_option")]
    pub name: Option<Option<String>>,
    pub alerts: Option<bool>,
}

/// Nouvelle recherche, déjà vérifiée.
#[derive(Debug, Clone)]
pub struct NewSearch {
    pub name: Option<String>,
    pub alerts: bool,
    pub criteria: JobCriteria,
}

/// Ce qui change dans une recherche enregistrée, déjà vérifié. `None` : rien.
#[derive(Debug, Clone)]
pub struct SearchChange {
    /// `Some(None)` : le nom choisi laisse la place aux mots cherchés.
    pub name: Option<Option<String>>,
    pub alerts: Option<bool>,
    /// Critères différents : il faut chercher de nouveau.
    pub criteria: Option<JobCriteria>,
}

impl JobSearchInput {
    /// Vérifie une nouvelle recherche. Son alerte est active, sauf avis contraire.
    pub fn create(self) -> CoreResult<NewSearch> {
        let name = checked_name(self.name.clone().flatten())?;
        let alerts = self.alerts.unwrap_or(true);
        let criteria = self.criteria_over(None).validate()?;
        ensure_telling(&criteria.query)?;
        Ok(NewSearch {
            name: name.filter(|name| *name != criteria.query),
            alerts,
            criteria,
        })
    }

    /// Vérifie ce qui change dans `current`. Sans critère dans le corps, ceux de la
    /// recherche ne sont même pas relus : un nouveau nom ne la relance jamais.
    pub fn change(self, current: &StoredSearch) -> CoreResult<SearchChange> {
        let name = self.name.clone().map(checked_name).transpose()?;
        let alerts = self.alerts;
        let criteria = if self.has_criteria() {
            Some(self.criteria_over(Some(&current.criteria)).validate()?)
        } else {
            None
        };
        let query = &criteria.as_ref().unwrap_or(&current.criteria).query;
        // Une recherche enregistrée avant cette règle se corrige à son rythme : changer son
        // lieu ou ses sites reste possible.
        if *query != current.criteria.query {
            ensure_telling(query)?;
        }
        Ok(SearchChange {
            name: name.map(|name| name.filter(|name| name != query)),
            alerts,
            criteria: criteria.filter(|criteria| *criteria != current.criteria),
        })
    }

    /// Vrai si le lieu change. Son texte, la commune et la distance vont ensemble : en
    /// envoyer un remplace les trois.
    fn has_place(&self) -> bool {
        self.place.is_some() || self.town_code.is_some() || self.radius_km.is_some()
    }

    fn has_criteria(&self) -> bool {
        self.query.is_some()
            || self.has_place()
            || self.contract_type.is_some()
            || self.posted_within_days.is_some()
            || self.sites.is_some()
    }

    /// Critères saisis ; un critère absent garde la valeur de `current`.
    fn criteria_over(self, current: Option<&JobCriteria>) -> JobCriteriaInput {
        let (place, town_code, radius_km) = match current.filter(|_| !self.has_place()) {
            Some(known) => (
                known.place.clone(),
                known.town_code.clone(),
                known.radius_km,
            ),
            None => (
                self.place.flatten(),
                self.town_code.flatten(),
                self.radius_km.flatten(),
            ),
        };
        JobCriteriaInput {
            query: self.query.or_else(|| current.map(|c| c.query.clone())),
            place,
            town_code,
            radius_km,
            contract_type: self
                .contract_type
                .unwrap_or_else(|| current.and_then(|c| c.contract_type)),
            posted_within_days: self
                .posted_within_days
                .or_else(|| current.map(|c| c.posted_within_days)),
            sites: self
                .sites
                .or_else(|| current.map(|c| c.sites.clone()))
                .unwrap_or_default(),
        }
    }
}

/// `422` si le mot cherché ne dit rien.
fn ensure_telling(query: &str) -> CoreResult<()> {
    if is_too_short(query) {
        return Err(CoreError::field("query", msg::QUERY_TOO_SHORT));
    }
    Ok(())
}

/// Nom saisi, sans ses espaces ; vide, la recherche portera ses mots.
fn checked_name(name: Option<String>) -> CoreResult<Option<String>> {
    let mut v = Validator::new();
    let name = optional_text(&mut v, "name", name, NAME_MAX);
    v.finish()?;
    Ok(name)
}

/// Critères saisis, à vérifier.
#[derive(Debug, Deserialize)]
pub struct JobCriteriaInput {
    pub query: Option<String>,
    #[serde(default)]
    pub place: Option<String>,
    #[serde(default)]
    pub town_code: Option<String>,
    #[serde(default)]
    pub radius_km: Option<i32>,
    #[serde(default)]
    pub contract_type: Option<ContractType>,
    #[serde(default)]
    pub posted_within_days: Option<i32>,
    #[serde(default)]
    pub sites: Vec<JobSite>,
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
        let place = optional_text(&mut v, "place", self.place, PLACE_MAX);
        // Une commune a toujours un nom : sans lieu, il n'y a plus de commune.
        let town_code = self.town_code.filter(|_| place.is_some());
        v.check(
            town_code
                .as_deref()
                .is_none_or(|code| towns::find(code).is_some()),
            "town_code",
            msg::INVALID_VALUE,
        );
        let radius = self.radius_km.unwrap_or(DEFAULT_RADIUS_KM);
        v.check(RADII_KM.contains(&radius), "radius_km", msg::INVALID_VALUE);
        let criteria = towns::locate(JobCriteria {
            query,
            place,
            radius_km: Some(radius),
            town_code,
            contract_type: self.contract_type,
            posted_within_days: days,
            sites: chosen_sites(&self.sites),
        });
        v.finish()?;
        Ok(criteria)
    }
}

/// Sites choisis, sans doublon et toujours dans le même ordre : deux choix égaux
/// donnent la même recherche. Tous cochés, c'est ne pas choisir.
fn chosen_sites(sites: &[JobSite]) -> Vec<JobSite> {
    let chosen: Vec<JobSite> = JobSite::ALL
        .iter()
        .copied()
        .filter(|site| sites.contains(site))
        .collect();
    if chosen.len() == JobSite::ALL.len() {
        Vec::new()
    } else {
        chosen
    }
}

/// Offre gardée pour la personne (`JobOffer` du contrat), sans son texte.
#[derive(Debug, Clone, Serialize)]
pub struct JobOffer {
    pub id: Uuid,
    pub title: String,
    pub company: String,
    pub location: Option<String>,
    /// Distance de la commune cherchée, quand l'annonce dit où est le poste.
    pub distance_km: Option<i32>,
    pub contract_type: Option<ContractType>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    /// Site où l'offre a été vue, tel qu'on l'écrit : « LinkedIn ».
    pub site: String,
    /// Le même site, parmi ceux que la personne peut choisir.
    pub site_key: JobSite,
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

/// Recherche enregistrée (`JobSearch` du contrat).
#[derive(Debug, Clone, Serialize)]
pub struct JobSearch {
    pub id: Uuid,
    pub name: String,
    pub criteria: JobCriteria,
    /// Domaine reconnu dans les mots cherchés (« compta » : la comptabilité). Toutes ses
    /// offres répondent alors à la recherche, quel que soit leur intitulé.
    pub domain: Option<String>,
    pub alerts: bool,
    pub new_offers: i64,
    /// `None` : le service n'a pas encore répondu à ces critères.
    #[serde(serialize_with = "utc_seconds_opt")]
    pub searched_at: Option<OffsetDateTime>,
    /// Vrai quand il est temps de chercher de nouveau.
    pub refresh_due: bool,
    /// Vrai s'il existe d'autres offres, plus anciennes, que Hublot ne garde pas.
    pub truncated: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
}

impl JobSearch {
    pub fn new(stored: StoredSearch) -> Self {
        Self {
            id: stored.id,
            name: stored.display_name(),
            domain: domains::name(&stored.criteria.query),
            criteria: stored.criteria,
            alerts: stored.alerts,
            new_offers: stored.new_offers,
            searched_at: stored.searched_at,
            refresh_due: stored
                .searched_at
                .is_none_or(|at| is_stale(at, OffsetDateTime::now_utc())),
            truncated: stored.truncated,
            created_at: stored.created_at,
        }
    }
}

/// La même recherche avec ses offres, les exactes d'abord (`JobSearchDetail`).
#[derive(Debug, Clone, Serialize)]
pub struct JobSearchDetail {
    #[serde(flatten)]
    pub search: JobSearch,
    pub offers: Vec<JobOffer>,
}

/// Réponse de `GET /api/job-searches`.
#[derive(Debug, Clone, Serialize)]
pub struct JobSearches {
    pub access: JobSearchAccess,
    /// Vrai si le serveur interroge aussi La bonne alternance.
    pub la_bonne_alternance: bool,
    pub items: Vec<JobSearch>,
    pub total: usize,
}

/// Une recherche dans l'export du compte : ses offres y ont leur texte.
#[derive(Debug, Clone, Serialize)]
pub struct JobSearchExport {
    #[serde(flatten)]
    pub search: JobSearch,
    pub offers: Vec<JobOfferDetail>,
}

/// Page de Hublot où se lit une recherche. Elle identifie aussi ses notifications.
pub fn search_link(id: Uuid) -> String {
    format!("/app/offers?search={id}")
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
            (
                serde_json::json!({ "query": "dev", "place": "Lyon", "town_code": "69999" }),
                "town_code",
            ),
            (
                serde_json::json!({ "query": "dev", "radius_km": 15 }),
                "radius_km",
            ),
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
    fn a_distance_needs_a_town() {
        let read = |body| {
            let criteria = input(body).validate().unwrap();
            (criteria.town_code, criteria.radius_km)
        };
        let lyon = Some("69123".to_owned());
        assert_eq!(
            read(serde_json::json!({ "query": "dev", "place": "Lyon", "town_code": "69123" })),
            (lyon.clone(), Some(30))
        );
        assert_eq!(
            read(
                serde_json::json!({ "query": "dev", "place": "Lyon", "town_code": "69123",
                                    "radius_km": 0 })
            ),
            (lyon, Some(0))
        );
        // Écrite en toutes lettres, la commune est reconnue, et sa distance gardée.
        assert_eq!(
            read(serde_json::json!({ "query": "dev", "place": "grenoble", "radius_km": 50 })),
            (Some("38185".to_owned()), Some(50))
        );
        // « Bretagne », ou un champ vidé : ni commune, ni distance.
        assert_eq!(
            read(serde_json::json!({ "query": "dev", "place": "Bretagne", "radius_km": 50 })),
            (None, None)
        );
        assert_eq!(
            read(serde_json::json!({ "query": "dev", "place": "", "town_code": "69123" })),
            (None, None)
        );
    }

    #[test]
    fn the_same_sites_make_the_same_search() {
        let read = |sites: Vec<&str>| {
            let body = serde_json::json!({ "query": "dev", "sites": sites });
            input(body).validate().unwrap().sites
        };
        assert_eq!(
            read(vec!["hellowork", "linkedin", "hellowork"]),
            [JobSite::Linkedin, JobSite::HelloWork]
        );
        // Tout cocher, c'est ne pas choisir.
        let all = JobSite::ALL.iter().map(|site| site.as_str()).collect();
        assert!(read(all).is_empty());
    }

    fn change(current: &StoredSearch, body: serde_json::Value) -> SearchChange {
        let input: JobSearchInput = serde_json::from_value(body).unwrap();
        input.change(current).unwrap()
    }

    #[test]
    fn a_change_only_carries_what_differs() {
        let body = serde_json::json!({ "query": "Comptable", "place": "Lyon",
                                       "town_code": "69123", "radius_km": 50,
                                       "contract_type": "cdi", "name": "Comptable" });
        let input: JobSearchInput = serde_json::from_value(body.clone()).unwrap();
        let new = input.create().unwrap();
        assert!(new.alerts);
        assert_eq!(new.name, None, "its words are already its name");
        let stored = StoredSearch {
            id: Uuid::nil(),
            name: None,
            criteria: new.criteria,
            alerts: true,
            new_offers: 0,
            truncated: false,
            searched_at: Some(OffsetDateTime::now_utc()),
            created_at: OffsetDateTime::now_utc(),
        };

        let nothing = change(&stored, serde_json::json!({}));
        assert!(nothing.name.is_none() && nothing.alerts.is_none() && nothing.criteria.is_none());
        assert!(change(&stored, body).criteria.is_none());
        let renamed = change(
            &stored,
            serde_json::json!({ "name": "Plan B", "alerts": false }),
        );
        assert_eq!(renamed.name, Some(Some("Plan B".to_owned())));
        assert_eq!(renamed.alerts, Some(false));
        assert!(renamed.criteria.is_none());

        // `null` efface, un champ absent ne change pas.
        let wider = change(&stored, serde_json::json!({ "contract_type": null }));
        let wider = wider.criteria.unwrap();
        assert_eq!(wider.contract_type, None);
        assert_eq!(wider.radius_km, Some(50));
        // Le lieu change d'un bloc.
        let moved = change(&stored, serde_json::json!({ "place": "Bretagne" }));
        let moved = moved.criteria.unwrap();
        assert_eq!((moved.town_code, moved.radius_km), (None, None));
        assert_eq!(moved.contract_type, Some(ContractType::Cdi));
    }

    #[test]
    fn one_letter_is_not_a_job_unless_it_is_a_language() {
        let create = |query: &str| {
            let input: JobSearchInput =
                serde_json::from_value(serde_json::json!({ "query": query })).unwrap();
            input.create()
        };
        for wrong in ["n", " N ", "é", "n.", "« n »"] {
            let err = create(wrong).unwrap_err();
            assert!(err.details().unwrap().contains_key("query"), "{wrong}");
        }
        for right in ["C", "r", "C.", "C++", "C#", "F#", "RH", "R&D"] {
            assert!(create(right).is_ok(), "{right}");
        }

        // Enregistrée avant cette règle, « n » peut encore changer de lieu.
        let old = StoredSearch {
            id: Uuid::nil(),
            name: None,
            criteria: input(serde_json::json!({ "query": "n" }))
                .validate()
                .unwrap(),
            alerts: true,
            new_offers: 0,
            truncated: false,
            searched_at: None,
            created_at: OffsetDateTime::now_utc(),
        };
        let moved = change(&old, serde_json::json!({ "query": "n", "place": "Lyon" }));
        assert_eq!(moved.criteria.unwrap().query, "n");
        let again: JobSearchInput =
            serde_json::from_value(serde_json::json!({ "query": "m" })).unwrap();
        assert!(again.change(&old).is_err());
    }

    #[test]
    fn two_spellings_ask_the_same_question() {
        let read = |body| input(body).validate().unwrap();
        let grenoble = read(
            serde_json::json!({ "query": "Administrateur Systèmes", "place": "Grenoble",
                                "radius_km": 30 }),
        );
        let same =
            read(serde_json::json!({ "query": "administrateur systemes", "place": "38000" }));
        assert!(grenoble.asks_the_same(&same));
        for other in [
            serde_json::json!({ "query": "administrateur systemes", "place": "Lyon" }),
            serde_json::json!({ "query": "administrateur systemes", "place": "38000",
                                "radius_km": 50 }),
            serde_json::json!({ "query": "administrateur systemes" }),
            serde_json::json!({ "query": "administrateur systemes", "place": "38000",
                                "sites": ["linkedin"] }),
        ] {
            assert!(!grenoble.asks_the_same(&read(other)));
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
