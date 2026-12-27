//! Certifications : le catalogue commun, et celles d'une personne.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use time::{Date, OffsetDateTime, SignedDuration};

use crate::domain::enums::{CertificationSource, CertificationStatus};
use crate::domain::serde_ext::utc_seconds;
use crate::domain::skill::{skill_key, unaccented};
use crate::domain::validate::required_text;
use crate::error::{CoreError, CoreResult, Validator};
use crate::messages::field as msg;

/// Nombre maximal de conseils à la fois : peu, pour qu'ils soient suivis.
pub const MAX_RECOMMENDATIONS: usize = 5;
/// Au-delà, les conseils sont à refaire : les annonces et le registre changent.
const ADVICE_DAYS: i64 = 30;
/// Longueur minimale d'une recherche.
const QUERY_MIN: usize = 2;
/// Longueur maximale d'une recherche.
const QUERY_MAX: usize = 200;

/// Certification du catalogue (`Certification` du contrat).
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
pub struct Certification {
    pub id: String,
    pub source: CertificationSource,
    pub title: String,
    pub issuer: Option<String>,
    pub url: String,
    pub topics: Vec<String>,
    pub valid_until: Option<Date>,
    /// Faux quand la certification est sortie du registre.
    pub active: bool,
}

/// Certification d'une personne (`UserCertification` du contrat).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct UserCertification {
    #[sqlx(flatten)]
    pub certification: Certification,
    pub status: CertificationStatus,
    /// Pourquoi l'IA la conseille ; `None` si la personne l'a ajoutée.
    pub reason: Option<String>,
    /// Compétences de la personne qu'elle prouve.
    pub skills: Vec<String>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: OffsetDateTime,
}

/// Réponse de `GET /api/certifications`.
#[derive(Debug, Clone, Serialize)]
pub struct CertificationsOverview {
    pub items: Vec<UserCertification>,
    pub total: usize,
    /// Vrai quand les conseils sont à refaire.
    pub outdated: bool,
    /// Date des données du registre.
    pub catalogue_updated_at: Date,
}

/// Conseil de l'IA, vérifié et prêt à être enregistré.
#[derive(Debug, Clone, PartialEq)]
pub struct Recommendation {
    pub id: String,
    pub reason: String,
    pub skills: Vec<String>,
}

/// Corps de `PUT /api/certifications/{id}`.
#[derive(Debug, Deserialize)]
pub struct CertificationChoice {
    #[serde(default)]
    pub status: Option<CertificationStatus>,
}

impl CertificationChoice {
    /// Statut choisi. `suggested` est réservé à l'IA.
    pub fn validate(self) -> CoreResult<CertificationStatus> {
        match self.status {
            Some(CertificationStatus::Suggested) => {
                Err(CoreError::field("status", msg::INVALID_VALUE))
            }
            Some(status) => Ok(status),
            None => Err(CoreError::field("status", msg::REQUIRED)),
        }
    }
}

/// Paramètres de `GET /api/certifications/search`.
#[derive(Debug, Deserialize)]
pub struct CertificationQuery {
    #[serde(default)]
    pub q: Option<String>,
}

impl CertificationQuery {
    /// Texte cherché, utile dès deux caractères.
    pub fn validate(self) -> CoreResult<String> {
        let mut v = Validator::new();
        let q = required_text(&mut v, "q", self.q, QUERY_MAX);
        v.check(q.chars().count() >= QUERY_MIN, "q", msg::SEARCH_TOO_SHORT);
        v.finish()?;
        Ok(q)
    }
}

/// Texte de recherche : minuscules, sans accent ni ponctuation, et une espace
/// devant chaque mot. « TOEIC® 4 compétences » devient « ` toeic 4 competences` ».
pub fn search_text(text: &str) -> String {
    let mut simple = String::with_capacity(text.len() + 1);
    let mut gap = true;
    for c in text.chars().flat_map(char::to_lowercase) {
        let is_mark = unaccented(c).is_some_and(str::is_empty);
        if !c.is_alphanumeric() && !is_mark {
            gap = true;
            continue;
        }
        if gap && !is_mark {
            simple.push(' ');
            gap = false;
        }
        match unaccented(c) {
            Some(plain) => simple.push_str(plain),
            None => simple.push(c),
        }
    }
    simple
}

/// Empreinte de ce qui sert à conseiller une personne : le poste visé et les
/// compétences à développer, quel que soit leur ordre.
pub fn advice_basis<'a>(
    target_role: Option<&str>,
    skills_to_learn: impl IntoIterator<Item = &'a str>,
) -> Vec<u8> {
    let mut keys: Vec<&str> = skills_to_learn.into_iter().collect();
    keys.sort_unstable();
    let role = target_role.map(skill_key).unwrap_or_default();
    Sha256::digest(format!("{role}\n{}", keys.join("\n"))).to_vec()
}

/// Vrai si un conseil donné à cette date est trop ancien.
pub fn advice_expired(recommended_at: OffsetDateTime, now: OffsetDateTime) -> bool {
    now > recommended_at + SignedDuration::days(ADVICE_DAYS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_basis_follows_the_role_and_the_skills_not_their_order() {
        let basis = |role, skills: &[&'static str]| advice_basis(role, skills.iter().copied());
        let first = basis(Some("Cariste"), &["caces", "anglais"]);
        assert_eq!(first, basis(Some(" cariste "), &["anglais", "caces"]));
        assert_ne!(first, basis(Some("Cariste"), &["caces"]));
        assert_ne!(first, basis(Some("Comptable"), &["caces", "anglais"]));
        assert_ne!(basis(None, &["caces"]), basis(Some("caces"), &[]));
    }

    #[test]
    fn search_ignores_case_accents_and_punctuation() {
        assert_eq!(
            search_text("TOEIC® 4 Compétences (écouter…)"),
            " toeic 4 competences ecouter"
        );
        // « é » en un caractère, puis en deux (texte copié depuis un PDF).
        assert_eq!(search_text("Qualité"), search_text("Qualite\u{301}"));
        assert_eq!(search_text("CI/CD, œuvre"), " ci cd oeuvre");
        assert_eq!(search_text(" % _ "), "");
    }

    #[test]
    fn advice_lasts_thirty_days() {
        let now = OffsetDateTime::now_utc();
        assert!(!advice_expired(now - SignedDuration::days(29), now));
        assert!(advice_expired(now - SignedDuration::days(31), now));
    }

    #[test]
    fn a_person_cannot_suggest_and_must_type_two_characters() {
        let choose = |status| CertificationChoice { status }.validate();
        assert!(choose(Some(CertificationStatus::Suggested)).is_err());
        assert!(choose(None).is_err());
        assert!(choose(Some(CertificationStatus::Passed)).is_ok());

        let search = |q: &str| CertificationQuery { q: Some(q.into()) }.validate();
        assert_eq!(search(" pi ").unwrap(), "pi");
        assert!(search(" p ").is_err());
        assert!(CertificationQuery { q: None }.validate().is_err());
    }
}
