//! Candidatures (`Application` du contrat) : objet, création, PATCH et filtres.

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::enums::{
    ApplicationSource, ApplicationStatus, ContractType, RemotePolicy, SkillImportance,
};
use crate::domain::serde_ext::{double_option, empty_as_none, utc_seconds};
use crate::domain::validate::{
    LONG_TEXT_MAX, MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, optional_text, optional_url, required_text,
};
use crate::error::{CoreResult, Validator};

/// Candidature telle que renvoyée par l'API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Application {
    pub id: Uuid,
    pub company: String,
    pub job_title: String,
    pub contract_type: Option<ContractType>,
    pub source: Option<ApplicationSource>,
    pub offer_url: Option<String>,
    pub offer_text: Option<String>,
    pub location: Option<String>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    pub status: ApplicationStatus,
    pub applied_at: Option<NaiveDate>,
    pub follow_up_at: Option<NaiveDate>,
    pub notes: Option<String>,
    #[sqlx(json(nullable))]
    pub match_analysis: Option<MatchAnalysis>,
    /// Vrai quand l'annonce a changé depuis sa dernière analyse.
    pub analysis_todo: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: DateTime<Utc>,
}

/// Analyse IA d'une offre par rapport au profil (stockée en JSONB).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MatchAnalysis {
    /// Adéquation de 0 à 100.
    pub score: i32,
    pub summary: String,
    pub strengths: Vec<String>,
    pub gaps: Vec<String>,
    pub likely_questions: Vec<String>,
    pub advice: Vec<String>,
    /// Compétences demandées, les plus importantes d'abord (absentes des
    /// analyses faites avant le sprint P9).
    #[serde(default)]
    pub skills: Vec<OfferSkill>,
    #[serde(serialize_with = "utc_seconds")]
    pub analyzed_at: DateTime<Utc>,
}

/// Compétence demandée par une annonce.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OfferSkill {
    /// Clé commune à tout Hublot ([`crate::domain::skill::skill_key`]).
    pub key: String,
    pub name: String,
    pub importance: SkillImportance,
    /// Vrai si le profil la couvrait au moment de l'analyse.
    pub covered: bool,
}

/// Champs modifiables d'une candidature, déjà validés.
#[derive(Debug, Clone)]
pub struct ApplicationFields {
    pub company: String,
    pub job_title: String,
    pub contract_type: Option<ContractType>,
    pub source: Option<ApplicationSource>,
    pub offer_url: Option<String>,
    pub offer_text: Option<String>,
    pub location: Option<String>,
    pub remote_policy: Option<RemotePolicy>,
    pub salary: Option<String>,
    pub status: ApplicationStatus,
    pub applied_at: Option<NaiveDate>,
    pub follow_up_at: Option<NaiveDate>,
    pub notes: Option<String>,
}

/// Corps de `POST /api/applications` (`company` et `job_title` obligatoires).
#[derive(Debug, Deserialize)]
pub struct NewApplication {
    pub company: Option<String>,
    pub job_title: Option<String>,
    #[serde(default)]
    pub contract_type: Option<ContractType>,
    #[serde(default)]
    pub source: Option<ApplicationSource>,
    #[serde(default)]
    pub offer_url: Option<String>,
    #[serde(default)]
    pub offer_text: Option<String>,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub remote_policy: Option<RemotePolicy>,
    #[serde(default)]
    pub salary: Option<String>,
    #[serde(default)]
    pub status: Option<ApplicationStatus>,
    #[serde(default)]
    pub applied_at: Option<NaiveDate>,
    #[serde(default)]
    pub follow_up_at: Option<NaiveDate>,
    #[serde(default)]
    pub notes: Option<String>,
}

impl NewApplication {
    /// Valide la création ; `status` vaut `wishlist` par défaut.
    pub fn validate(self) -> CoreResult<ApplicationFields> {
        let mut v = Validator::new();
        let fields = ApplicationFields {
            company: required_text(&mut v, "company", self.company, SHORT_TEXT_MAX),
            job_title: required_text(&mut v, "job_title", self.job_title, SHORT_TEXT_MAX),
            contract_type: self.contract_type,
            source: self.source,
            offer_url: optional_url(&mut v, "offer_url", self.offer_url),
            offer_text: optional_text(&mut v, "offer_text", self.offer_text, LONG_TEXT_MAX),
            location: optional_text(&mut v, "location", self.location, SHORT_TEXT_MAX),
            remote_policy: self.remote_policy,
            salary: optional_text(&mut v, "salary", self.salary, SHORT_TEXT_MAX),
            status: self.status.unwrap_or(ApplicationStatus::Wishlist),
            applied_at: self.applied_at,
            follow_up_at: self.follow_up_at,
            notes: optional_text(&mut v, "notes", self.notes, MEDIUM_TEXT_MAX),
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Corps de `PATCH /api/applications/{id}` : seuls les champs présents changent,
/// `null` efface un champ facultatif.
#[derive(Debug, Default, Deserialize)]
pub struct ApplicationPatch {
    pub company: Option<String>,
    pub job_title: Option<String>,
    #[serde(default, deserialize_with = "double_option")]
    pub contract_type: Option<Option<ContractType>>,
    #[serde(default, deserialize_with = "double_option")]
    pub source: Option<Option<ApplicationSource>>,
    #[serde(default, deserialize_with = "double_option")]
    pub offer_url: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub offer_text: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub location: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub remote_policy: Option<Option<RemotePolicy>>,
    #[serde(default, deserialize_with = "double_option")]
    pub salary: Option<Option<String>>,
    pub status: Option<ApplicationStatus>,
    #[serde(default, deserialize_with = "double_option")]
    pub applied_at: Option<Option<NaiveDate>>,
    #[serde(default, deserialize_with = "double_option")]
    pub follow_up_at: Option<Option<NaiveDate>>,
    #[serde(default, deserialize_with = "double_option")]
    pub notes: Option<Option<String>>,
}

impl ApplicationPatch {
    /// Applique le PATCH sur la candidature existante et valide le résultat.
    pub fn apply(self, current: &Application) -> CoreResult<ApplicationFields> {
        let mut v = Validator::new();
        let text = |v: &mut Validator,
                    field: &str,
                    patch: Option<Option<String>>,
                    old: &Option<String>,
                    max| {
            match patch {
                None => old.clone(),
                Some(value) => optional_text(v, field, value, max),
            }
        };
        let fields = ApplicationFields {
            company: match self.company {
                None => current.company.clone(),
                some => required_text(&mut v, "company", some, SHORT_TEXT_MAX),
            },
            job_title: match self.job_title {
                None => current.job_title.clone(),
                some => required_text(&mut v, "job_title", some, SHORT_TEXT_MAX),
            },
            contract_type: self.contract_type.unwrap_or(current.contract_type),
            source: self.source.unwrap_or(current.source),
            offer_url: match self.offer_url {
                None => current.offer_url.clone(),
                Some(value) => optional_url(&mut v, "offer_url", value),
            },
            offer_text: text(
                &mut v,
                "offer_text",
                self.offer_text,
                &current.offer_text,
                LONG_TEXT_MAX,
            ),
            location: text(
                &mut v,
                "location",
                self.location,
                &current.location,
                SHORT_TEXT_MAX,
            ),
            remote_policy: self.remote_policy.unwrap_or(current.remote_policy),
            salary: text(
                &mut v,
                "salary",
                self.salary,
                &current.salary,
                SHORT_TEXT_MAX,
            ),
            status: self.status.unwrap_or(current.status),
            applied_at: self.applied_at.unwrap_or(current.applied_at),
            follow_up_at: self.follow_up_at.unwrap_or(current.follow_up_at),
            notes: text(&mut v, "notes", self.notes, &current.notes, MEDIUM_TEXT_MAX),
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Tri de la liste des candidatures (`?sort=`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ApplicationSort {
    /// Dernières modifiées d'abord (défaut).
    #[default]
    UpdatedDesc,
    /// Dernières créées d'abord.
    CreatedDesc,
    /// Relance la plus proche d'abord (sans date de relance à la fin).
    FollowUpAsc,
}

impl std::str::FromStr for ApplicationSort {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "updated_desc" => Ok(Self::UpdatedDesc),
            "created_desc" => Ok(Self::CreatedDesc),
            "follow_up_asc" => Ok(Self::FollowUpAsc),
            other => Err(format!("unknown sort `{other}`")),
        }
    }
}

/// Paramètres de `GET /api/applications`.
#[derive(Debug, Default, Deserialize)]
pub struct ApplicationQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub status: Option<ApplicationStatus>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub contract_type: Option<ContractType>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub q: Option<String>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub analysis_todo: Option<bool>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub sort: Option<ApplicationSort>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Application {
        Application {
            id: Uuid::new_v4(),
            company: "Acme".into(),
            job_title: "Développeur backend".into(),
            contract_type: Some(ContractType::Cdi),
            source: None,
            offer_url: None,
            offer_text: None,
            location: Some("Lyon".into()),
            remote_policy: None,
            salary: None,
            status: ApplicationStatus::Applied,
            applied_at: None,
            follow_up_at: None,
            notes: Some("Relancer RH".into()),
            match_analysis: None,
            analysis_todo: false,
            created_at: Utc::now(),
            updated_at: Utc::now(),
        }
    }

    #[test]
    fn patch_changes_only_present_fields_and_null_clears() {
        let patch: ApplicationPatch = serde_json::from_value(serde_json::json!({
            "status": "interview",
            "notes": null,
            "contract_type": null
        }))
        .unwrap();
        let fields = patch.apply(&sample()).unwrap();
        assert_eq!(fields.status, ApplicationStatus::Interview);
        assert_eq!(fields.notes, None);
        assert_eq!(fields.contract_type, None);
        assert_eq!(fields.location.as_deref(), Some("Lyon"));
        assert_eq!(fields.company, "Acme");
    }

    #[test]
    fn analyses_saved_before_the_skills_stay_readable() {
        let old: MatchAnalysis = serde_json::from_value(serde_json::json!({
            "score": 70, "summary": "Bon profil.", "strengths": [], "gaps": [],
            "likely_questions": [], "advice": [], "analyzed_at": "2026-12-01T10:00:00Z"
        }))
        .unwrap();
        assert!(old.skills.is_empty());
    }

    #[test]
    fn patch_cannot_empty_a_required_field() {
        let patch: ApplicationPatch =
            serde_json::from_value(serde_json::json!({ "company": "  " })).unwrap();
        let err = patch.apply(&sample()).unwrap_err();
        assert!(err.details().unwrap().contains_key("company"));
    }
}
