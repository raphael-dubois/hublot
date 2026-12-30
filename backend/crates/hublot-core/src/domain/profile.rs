//! Profil professionnel (`Profile` du contrat), base de la personnalisation IA.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::domain::enums::{ContractType, ExperienceLevel, Language, Situation};
use crate::domain::serde_ext::utc_seconds;
use crate::domain::validate::{
    MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, is_valid_month, optional_text, required_text, text_list,
};
use crate::error::{CoreResult, Validator};
use crate::messages::field as msg;

/// Nombre maximal de compétences, d'expériences ou de formations.
pub const MAX_ITEMS: usize = 50;
/// Années acceptées pour une formation.
pub const EDUCATION_YEARS: std::ops::RangeInclusive<i32> = 1950..=2100;

/// Profil renvoyé par `GET /api/profile`.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Profile {
    pub situation: Situation,
    pub contract_types: Vec<ContractType>,
    pub target_role: Option<String>,
    pub experience_level: Option<ExperienceLevel>,
    pub location: Option<String>,
    pub skills: Vec<String>,
    #[sqlx(json)]
    pub experiences: Vec<Experience>,
    #[sqlx(json)]
    pub education: Vec<Education>,
    pub summary: Option<String>,
    #[sqlx(json(nullable))]
    pub current_job: Option<CurrentJob>,
    pub interview_language: Language,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: OffsetDateTime,
}

/// Expérience professionnelle (dates au format `AAAA-MM`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Experience {
    pub title: Option<String>,
    pub company: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

/// Diplôme ou formation, en années seules. Un début sans fin : études en cours.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Education {
    pub degree: Option<String>,
    pub school: Option<String>,
    /// Année de début. Absente des profils enregistrés avant ce champ.
    #[serde(default)]
    pub start_year: Option<i32>,
    /// Année de fin ou d'obtention, même prévue.
    #[serde(default)]
    pub year: Option<i32>,
}

/// Emploi actuel (utile aux salariés : entretien annuel, négociation).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CurrentJob {
    pub title: Option<String>,
    pub company: Option<String>,
    #[serde(default)]
    pub since: Option<String>,
}

/// Profil proposé d'après un CV (`POST /api/profile/import`), avec les mêmes
/// règles que `PUT /api/profile`. Rien n'est enregistré : la personne relit.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProfileDraft {
    pub target_role: Option<String>,
    pub experience_level: Option<ExperienceLevel>,
    pub location: Option<String>,
    pub skills: Vec<String>,
    pub experiences: Vec<Experience>,
    pub education: Vec<Education>,
    pub summary: Option<String>,
    pub current_job: Option<CurrentJob>,
}

/// Corps de `PUT /api/profile` : remplacement complet. Un champ absent reprend
/// sa valeur par défaut (celle d'un profil vide).
#[derive(Debug, Deserialize)]
pub struct ProfileInput {
    #[serde(default)]
    pub situation: Option<Situation>,
    #[serde(default)]
    pub contract_types: Vec<ContractType>,
    #[serde(default)]
    pub target_role: Option<String>,
    #[serde(default)]
    pub experience_level: Option<ExperienceLevel>,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub skills: Vec<String>,
    #[serde(default)]
    pub experiences: Vec<Experience>,
    #[serde(default)]
    pub education: Vec<Education>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub current_job: Option<CurrentJob>,
    #[serde(default)]
    pub interview_language: Option<Language>,
}

/// Profil validé, prêt à être enregistré.
#[derive(Debug, Clone)]
pub struct ValidProfile {
    pub situation: Situation,
    pub contract_types: Vec<ContractType>,
    pub target_role: Option<String>,
    pub experience_level: Option<ExperienceLevel>,
    pub location: Option<String>,
    pub skills: Vec<String>,
    pub experiences: Vec<Experience>,
    pub education: Vec<Education>,
    pub summary: Option<String>,
    pub current_job: Option<CurrentJob>,
    pub interview_language: Language,
}

impl ProfileInput {
    /// Nettoie et valide le profil (dates `AAAA-MM`, longueurs, doublons).
    pub fn validate(self) -> CoreResult<ValidProfile> {
        let mut v = Validator::new();

        let mut contract_types = Vec::new();
        for contract_type in self.contract_types {
            if !contract_types.contains(&contract_type) {
                contract_types.push(contract_type);
            }
        }

        let target_role = optional_text(&mut v, "target_role", self.target_role, SHORT_TEXT_MAX);
        let location = optional_text(&mut v, "location", self.location, SHORT_TEXT_MAX);
        let summary = optional_text(&mut v, "summary", self.summary, MEDIUM_TEXT_MAX);
        let skills = text_list(&mut v, "skills", self.skills, MAX_ITEMS, 80);

        if self.experiences.len() > MAX_ITEMS {
            v.add("experiences", msg::TOO_MANY_ITEMS);
        }
        let experiences = self
            .experiences
            .into_iter()
            .map(|e| validate_experience(&mut v, e))
            .collect();

        if self.education.len() > MAX_ITEMS {
            v.add("education", msg::TOO_MANY_ITEMS);
        }
        let education = self
            .education
            .into_iter()
            .map(|e| validate_education(&mut v, e))
            .collect();

        let current_job = self
            .current_job
            .map(|job| validate_current_job(&mut v, job));

        v.finish()?;
        Ok(ValidProfile {
            situation: self.situation.unwrap_or(Situation::JobSeeking),
            contract_types,
            target_role,
            experience_level: self.experience_level,
            location,
            skills,
            experiences,
            education,
            summary,
            current_job,
            interview_language: self.interview_language.unwrap_or(Language::Fr),
        })
    }
}

fn validate_month(v: &mut Validator, field: &str, value: Option<String>) -> Option<String> {
    let value = optional_text(v, field, value, 7)?;
    if !is_valid_month(&value) {
        v.add(field, msg::INVALID_MONTH);
    }
    Some(value)
}

fn validate_experience(v: &mut Validator, e: Experience) -> Experience {
    Experience {
        title: Some(required_text(v, "experiences", e.title, SHORT_TEXT_MAX)),
        company: optional_text(v, "experiences", e.company, SHORT_TEXT_MAX),
        start_date: validate_month(v, "experiences", e.start_date),
        end_date: validate_month(v, "experiences", e.end_date),
        description: optional_text(v, "experiences", e.description, MEDIUM_TEXT_MAX),
    }
}

fn validate_education(v: &mut Validator, e: Education) -> Education {
    for year in [e.start_year, e.year].into_iter().flatten() {
        v.check(
            EDUCATION_YEARS.contains(&year),
            "education",
            msg::INVALID_YEAR,
        );
    }
    if let (Some(start), Some(end)) = (e.start_year, e.year) {
        v.check(start <= end, "education", msg::END_BEFORE_START);
    }
    Education {
        degree: Some(required_text(v, "education", e.degree, SHORT_TEXT_MAX)),
        school: optional_text(v, "education", e.school, SHORT_TEXT_MAX),
        start_year: e.start_year,
        year: e.year,
    }
}

fn validate_current_job(v: &mut Validator, job: CurrentJob) -> CurrentJob {
    CurrentJob {
        title: Some(required_text(v, "current_job", job.title, SHORT_TEXT_MAX)),
        company: optional_text(v, "current_job", job.company, SHORT_TEXT_MAX),
        since: validate_month(v, "current_job", job.since),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_take_empty_profile_defaults() {
        let input: ProfileInput = serde_json::from_str("{}").unwrap();
        let profile = input.validate().unwrap();
        assert_eq!(profile.situation, Situation::JobSeeking);
        assert_eq!(profile.interview_language, Language::Fr);
        assert!(profile.skills.is_empty());
    }

    #[test]
    fn invalid_month_is_reported_on_the_list_field() {
        let input: ProfileInput = serde_json::from_value(serde_json::json!({
            "experiences": [{ "title": "Dev", "company": "Acme", "start_date": "2025-3" }]
        }))
        .unwrap();
        let err = input.validate().unwrap_err();
        assert_eq!(err.details().unwrap()["experiences"], msg::INVALID_MONTH);
    }

    /// Contrat, section 1.2 : l'erreur d'un élément de liste est rattachée à
    /// la liste, et son message suffit à la comprendre (plage attendue).
    #[test]
    fn invalid_year_is_reported_on_the_education_list_with_the_range() {
        let input: ProfileInput = serde_json::from_value(serde_json::json!({
            "education": [
                { "degree": "Licence", "school": "Lyon", "year": 2020 },
                { "degree": "Master", "school": "Lyon", "year": 1949 }
            ]
        }))
        .unwrap();
        let err = input.validate().unwrap_err();
        let details = err.details().unwrap();
        assert_eq!(details.len(), 1);
        assert_eq!(details["education"], msg::INVALID_YEAR);
        assert!(msg::INVALID_YEAR.contains("1950") && msg::INVALID_YEAR.contains("2100"));
    }

    #[test]
    fn studies_have_a_start_an_end_both_or_neither() {
        let check = |start: Option<i32>, end: Option<i32>| {
            let input: ProfileInput = serde_json::from_value(serde_json::json!({
                "education": [{ "degree": "Licence", "start_year": start, "year": end }]
            }))
            .unwrap();
            input.validate()
        };
        for (start, end) in [
            (Some(2021), Some(2024)),
            (Some(2024), Some(2024)),
            (Some(2024), None),
            (None, Some(2024)),
            (None, None),
        ] {
            let saved = &check(start, end).unwrap().education[0];
            assert_eq!((saved.start_year, saved.year), (start, end));
        }
        for (start, end, message) in [
            (Some(1949), Some(2024), msg::INVALID_YEAR),
            (Some(2025), Some(2024), msg::END_BEFORE_START),
        ] {
            let refused = check(start, end).unwrap_err();
            assert_eq!(refused.details().unwrap()["education"], message);
        }
    }

    /// Un profil enregistré avant `start_year` n'a que l'année de fin.
    #[test]
    fn studies_saved_with_a_single_year_keep_it() {
        let saved: Education =
            serde_json::from_str(r#"{ "degree": "Master", "school": "Lyon", "year": 2020 }"#)
                .unwrap();
        assert_eq!((saved.start_year, saved.year), (None, Some(2020)));
    }

    #[test]
    fn empty_optional_sub_fields_become_null() {
        let input: ProfileInput = serde_json::from_value(serde_json::json!({
            "experiences": [{ "title": "Dev", "company": " ", "start_date": "" }],
            "education": [{ "degree": "Master", "school": "" }],
            "current_job": { "title": "Dev", "company": null }
        }))
        .unwrap();
        let profile = input.validate().unwrap();
        assert_eq!(profile.experiences[0].company, None);
        assert_eq!(profile.experiences[0].start_date, None);
        assert_eq!(profile.education[0].school, None);
        assert_eq!(profile.education[0].start_year, None);
        assert_eq!(profile.education[0].year, None);
        let job = profile.current_job.unwrap();
        assert_eq!((job.company, job.since), (None, None));
    }
}
