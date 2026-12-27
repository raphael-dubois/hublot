//! Entretiens : entretiens réels déclarés (`RealInterview`) et simulations
//! orales (`MockInterview`, `Turn`, `Evaluation`), plus la progression.

use std::collections::HashSet;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::domain::enums::{
    AnswerMode, CriterionKey, Language, MockDifficulty, MockKind, MockStatus, RealInterviewKind,
    RealInterviewOutcome,
};
use crate::domain::serde_ext::{
    double_option, empty_as_none, optional_date, utc_seconds, utc_seconds_opt,
};
use crate::domain::skill::{SKILL_NAME_MAX, skill_key};
use crate::domain::validate::{
    MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, optional_text, required_text, text_list,
};
use crate::error::{CoreResult, Validator};
use crate::interview::{MAX_FOCUS_SKILLS, MAX_QUESTIONS, MIN_QUESTIONS};
use crate::messages::field as msg;

// --- Entretiens réels ------------------------------------------------------

/// Entretien réel déclaré par l'utilisateur.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RealInterview {
    pub id: Uuid,
    pub application_id: Option<Uuid>,
    pub company: String,
    pub date: Date,
    pub round_number: i32,
    pub kind: RealInterviewKind,
    pub questions_asked: Option<String>,
    pub went_well: Option<String>,
    pub went_badly: Option<String>,
    pub feeling: Option<i16>,
    pub outcome: RealInterviewOutcome,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: OffsetDateTime,
}

/// Champs d'un entretien réel, validés. `company` vaut `None` quand elle doit
/// être recopiée depuis la candidature liée.
#[derive(Debug, Clone)]
pub struct RealInterviewFields {
    pub application_id: Option<Uuid>,
    pub company: Option<String>,
    pub date: Date,
    pub round_number: i32,
    pub kind: RealInterviewKind,
    pub questions_asked: Option<String>,
    pub went_well: Option<String>,
    pub went_badly: Option<String>,
    pub feeling: Option<i16>,
    pub outcome: RealInterviewOutcome,
}

/// Corps de `POST /api/real-interviews` (`date` et `kind` obligatoires).
#[derive(Debug, Default, Deserialize)]
pub struct NewRealInterview {
    #[serde(default)]
    pub application_id: Option<Uuid>,
    #[serde(default)]
    pub company: Option<String>,
    #[serde(default, deserialize_with = "optional_date")]
    pub date: Option<Date>,
    #[serde(default)]
    pub round_number: Option<i32>,
    pub kind: Option<RealInterviewKind>,
    #[serde(default)]
    pub questions_asked: Option<String>,
    #[serde(default)]
    pub went_well: Option<String>,
    #[serde(default)]
    pub went_badly: Option<String>,
    #[serde(default)]
    pub feeling: Option<i16>,
    #[serde(default)]
    pub outcome: Option<RealInterviewOutcome>,
}

impl NewRealInterview {
    /// Valide la déclaration ; `company` est obligatoire sans candidature liée.
    pub fn validate(self) -> CoreResult<RealInterviewFields> {
        let mut v = Validator::new();
        let company = optional_text(&mut v, "company", self.company, SHORT_TEXT_MAX);
        if company.is_none() && self.application_id.is_none() {
            v.add("company", msg::COMPANY_REQUIRED_WITHOUT_APPLICATION);
        }
        v.check(self.date.is_some(), "date", msg::REQUIRED);
        v.check(self.kind.is_some(), "kind", msg::REQUIRED);
        let round_number = self.round_number.unwrap_or(1);
        check_round_and_feeling(&mut v, round_number, self.feeling);
        let fields = RealInterviewFields {
            application_id: self.application_id,
            company,
            // Une date absente est déjà refusée : cette valeur ne sort pas d'ici.
            date: self.date.unwrap_or(Date::MIN),
            round_number,
            kind: self.kind.unwrap_or(RealInterviewKind::Other),
            questions_asked: optional_text(
                &mut v,
                "questions_asked",
                self.questions_asked,
                MEDIUM_TEXT_MAX,
            ),
            went_well: optional_text(&mut v, "went_well", self.went_well, MEDIUM_TEXT_MAX),
            went_badly: optional_text(&mut v, "went_badly", self.went_badly, MEDIUM_TEXT_MAX),
            feeling: self.feeling,
            outcome: self.outcome.unwrap_or(RealInterviewOutcome::Pending),
        };
        v.finish()?;
        Ok(fields)
    }
}

/// Corps de `PATCH /api/real-interviews/{id}`.
#[derive(Debug, Default, Deserialize)]
pub struct RealInterviewPatch {
    #[serde(default, deserialize_with = "double_option")]
    pub application_id: Option<Option<Uuid>>,
    pub company: Option<String>,
    #[serde(default, deserialize_with = "optional_date")]
    pub date: Option<Date>,
    pub round_number: Option<i32>,
    pub kind: Option<RealInterviewKind>,
    #[serde(default, deserialize_with = "double_option")]
    pub questions_asked: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub went_well: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub went_badly: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub feeling: Option<Option<i16>>,
    pub outcome: Option<RealInterviewOutcome>,
}

impl RealInterviewPatch {
    /// Applique le PATCH sur l'entretien existant et valide le résultat.
    pub fn apply(self, current: &RealInterview) -> CoreResult<RealInterviewFields> {
        let mut v = Validator::new();
        let text = |v: &mut Validator,
                    field: &str,
                    patch: Option<Option<String>>,
                    old: &Option<String>| {
            match patch {
                None => old.clone(),
                Some(value) => optional_text(v, field, value, MEDIUM_TEXT_MAX),
            }
        };
        let company = match self.company {
            None => current.company.clone(),
            some => required_text(&mut v, "company", some, SHORT_TEXT_MAX),
        };
        let round_number = self.round_number.unwrap_or(current.round_number);
        let feeling = self.feeling.unwrap_or(current.feeling);
        check_round_and_feeling(&mut v, round_number, feeling);
        let fields = RealInterviewFields {
            application_id: self.application_id.unwrap_or(current.application_id),
            company: Some(company),
            date: self.date.unwrap_or(current.date),
            round_number,
            kind: self.kind.unwrap_or(current.kind),
            questions_asked: text(
                &mut v,
                "questions_asked",
                self.questions_asked,
                &current.questions_asked,
            ),
            went_well: text(&mut v, "went_well", self.went_well, &current.went_well),
            went_badly: text(&mut v, "went_badly", self.went_badly, &current.went_badly),
            feeling,
            outcome: self.outcome.unwrap_or(current.outcome),
        };
        v.finish()?;
        Ok(fields)
    }
}

fn check_round_and_feeling(v: &mut Validator, round_number: i32, feeling: Option<i16>) {
    v.check(
        (1..=20).contains(&round_number),
        "round_number",
        msg::ROUND_NUMBER_RANGE,
    );
    if let Some(feeling) = feeling {
        v.check((1..=5).contains(&feeling), "feeling", msg::FEELING_RANGE);
    }
}

/// Paramètres de `GET /api/real-interviews`.
#[derive(Debug, Default, Deserialize)]
pub struct RealInterviewQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub application_id: Option<Uuid>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

// --- Simulations -----------------------------------------------------------

/// Personnage fictif qui mène la simulation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Interviewer {
    pub name: String,
    pub role: String,
}

/// Simulation d'entretien (sans les tours ni l'évaluation).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct MockInterview {
    pub id: Uuid,
    pub application_id: Option<Uuid>,
    pub kind: MockKind,
    pub difficulty: MockDifficulty,
    pub question_count: i32,
    pub language: Language,
    pub target_round: i32,
    #[sqlx(json)]
    pub interviewer: Interviewer,
    pub status: MockStatus,
    pub current_index: i32,
    pub overall_score: Option<i32>,
    /// Compétences travaillées pendant la simulation (0 à 3).
    pub focus_skills: Vec<String>,
    #[serde(serialize_with = "utc_seconds")]
    pub started_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub ended_at: Option<OffsetDateTime>,
}

/// Audio d'une question, prêt à être joué par le navigateur.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct QuestionAudio {
    pub mime_type: &'static str,
    pub base64: String,
}

impl QuestionAudio {
    /// Encode un fichier WAV complet.
    pub fn wav(bytes: &[u8]) -> Self {
        Self {
            mime_type: "audio/wav",
            base64: BASE64.encode(bytes),
        }
    }
}

/// Un échange question / réponse.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Turn {
    #[sqlx(rename = "turn_index")]
    pub index: i32,
    pub question_text: String,
    /// Rempli uniquement dans les réponses de création et de `/answer`.
    #[sqlx(skip)]
    pub question_audio: Option<QuestionAudio>,
    pub answer_transcript: Option<String>,
    pub answer_mode: Option<AnswerMode>,
    pub answer_duration_ms: Option<i32>,
}

/// Note d'un critère de la grille.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CriterionScore {
    pub key: CriterionKey,
    pub label: String,
    pub score: i32,
    pub comment: String,
}

/// Retour sur une question.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QuestionFeedback {
    pub index: i32,
    pub question: String,
    pub answer_summary: String,
    pub score: i32,
    pub feedback: String,
    pub better_answer: String,
}

/// Note d'une compétence travaillée pendant la simulation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SkillScore {
    /// Le nom de `focus_skills`, jamais celui qu'écrirait l'IA.
    pub name: String,
    pub score: i32,
    pub comment: String,
}

/// Évaluation finale d'une simulation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Evaluation {
    /// Moyenne des critères, calculée par le backend (jamais recopiée de l'IA).
    pub overall_score: i32,
    pub verdict: String,
    pub criteria: Vec<CriterionScore>,
    pub per_question: Vec<QuestionFeedback>,
    pub strengths: Vec<String>,
    pub improvements: Vec<String>,
    pub next_steps: Vec<String>,
    /// Une note par compétence visée que l'entretien a abordée. Absente des bilans
    /// enregistrés avant l'entraînement ciblé : ils se lisent comme une liste vide.
    #[serde(default)]
    pub skills: Vec<SkillScore>,
}

/// Détail d'une simulation : `MockInterview & { turns, evaluation }`.
#[derive(Debug, Clone, Serialize)]
pub struct MockInterviewDetail {
    #[serde(flatten)]
    pub interview: MockInterview,
    pub turns: Vec<Turn>,
    pub evaluation: Option<Evaluation>,
}

/// Corps de `POST /api/mock-interviews`.
#[derive(Debug, Default, Deserialize)]
pub struct NewMockInterview {
    pub kind: Option<MockKind>,
    #[serde(default)]
    pub difficulty: Option<MockDifficulty>,
    #[serde(default)]
    pub question_count: Option<i32>,
    #[serde(default)]
    pub application_id: Option<Uuid>,
    #[serde(default)]
    pub language: Option<Language>,
    #[serde(default)]
    pub focus_skills: Option<Vec<String>>,
}

/// Paramètres validés d'une nouvelle simulation (`language` vaut `None` :
/// la langue d'entretien du profil sera utilisée).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MockInterviewSettings {
    pub kind: MockKind,
    pub difficulty: MockDifficulty,
    pub question_count: i32,
    pub application_id: Option<Uuid>,
    pub language: Option<Language>,
    pub focus_skills: Vec<String>,
}

impl NewMockInterview {
    /// Valide : `kind` obligatoire, 3 à 12 questions (6 par défaut), 3
    /// compétences visées au plus.
    pub fn validate(self) -> CoreResult<MockInterviewSettings> {
        let mut v = Validator::new();
        v.check(self.kind.is_some(), "kind", msg::REQUIRED);
        let question_count = self.question_count.unwrap_or(6);
        v.check(
            (MIN_QUESTIONS..=MAX_QUESTIONS).contains(&question_count),
            "question_count",
            msg::QUESTION_COUNT_RANGE,
        );
        let mut focus_skills = text_list(
            &mut v,
            "focus_skills",
            self.focus_skills.unwrap_or_default(),
            MAX_FOCUS_SKILLS,
            SKILL_NAME_MAX,
        );
        // « K8s » et « Kubernetes » : une seule compétence, donc une seule note.
        let mut known = HashSet::new();
        focus_skills.retain(|name| known.insert(skill_key(name)));
        v.finish()?;
        Ok(MockInterviewSettings {
            kind: self.kind.unwrap_or(MockKind::Hr),
            difficulty: self.difficulty.unwrap_or(MockDifficulty::Standard),
            question_count,
            application_id: self.application_id,
            language: self.language,
            focus_skills,
        })
    }
}

/// Paramètres de `GET /api/mock-interviews`.
#[derive(Debug, Default, Deserialize)]
pub struct MockInterviewQuery {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub status: Option<MockStatus>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

/// Réponse de `POST /api/mock-interviews`.
#[derive(Debug, Clone, Serialize)]
pub struct StartedInterview {
    pub interview: MockInterview,
    pub turn: Turn,
}

/// Réponse de `POST /api/mock-interviews/{id}/answer`.
#[derive(Debug, Clone, Serialize)]
pub struct AnswerOutcome {
    pub answered_turn: Turn,
    pub next_turn: Option<Turn>,
    pub is_last: bool,
}

/// Réponse de `POST /api/mock-interviews/{id}/finish`.
#[derive(Debug, Clone, Serialize)]
pub struct FinishedInterview {
    pub interview: MockInterview,
    pub evaluation: Option<Evaluation>,
}

// --- Progression -------------------------------------------------------------

/// Un point de la courbe de progression.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ProgressPoint {
    pub id: Uuid,
    pub kind: MockKind,
    pub overall_score: i32,
    #[serde(serialize_with = "utc_seconds")]
    pub ended_at: OffsetDateTime,
}

/// Moyenne d'un critère sur toutes les simulations terminées.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CriterionAverage {
    pub key: CriterionKey,
    pub label: String,
    pub average: i32,
}

/// Réponse de `GET /api/stats/progress`.
#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    pub interviews: Vec<ProgressPoint>,
    pub criteria_averages: Vec<CriterionAverage>,
    /// Moyenne des 3 dernières simulations terminées moins celle des 3
    /// précédentes ; `null` s'il y en a moins de 4.
    pub trend: Option<i32>,
}

#[cfg(test)]
mod tests {
    use time::macros::date;

    use super::*;

    #[test]
    fn real_interview_needs_company_without_application() {
        let err = NewRealInterview {
            date: Some(date!(2026 - 11 - 28)),
            kind: Some(RealInterviewKind::Hr),
            ..NewRealInterview::default()
        }
        .validate()
        .unwrap_err();
        assert!(err.details().unwrap().contains_key("company"));

        let ok = NewRealInterview {
            application_id: Some(Uuid::new_v4()),
            date: Some(date!(2026 - 11 - 28)),
            kind: Some(RealInterviewKind::Hr),
            ..NewRealInterview::default()
        }
        .validate()
        .unwrap();
        assert_eq!(ok.round_number, 1);
        assert_eq!(ok.outcome, RealInterviewOutcome::Pending);
    }

    #[test]
    fn feeling_and_question_count_are_bounded() {
        let err = NewRealInterview {
            company: Some("Acme".into()),
            date: Some(date!(2026 - 11 - 28)),
            kind: Some(RealInterviewKind::Hr),
            feeling: Some(6),
            ..NewRealInterview::default()
        }
        .validate()
        .unwrap_err();
        assert!(err.details().unwrap().contains_key("feeling"));

        let err = NewMockInterview {
            kind: Some(MockKind::Hr),
            question_count: Some(13),
            ..NewMockInterview::default()
        }
        .validate()
        .unwrap_err();
        assert!(err.details().unwrap().contains_key("question_count"));
    }

    #[test]
    fn focus_skills_are_cleaned_and_bounded() {
        let validate = |names: &[&str]| {
            NewMockInterview {
                kind: Some(MockKind::Technical),
                focus_skills: Some(names.iter().map(|name| (*name).to_owned()).collect()),
                ..NewMockInterview::default()
            }
            .validate()
        };
        let focus = |names: &[&str]| validate(names).unwrap().focus_skills;
        assert!(focus(&[]).is_empty());
        // Une même compétence, écrite de deux façons, ne compte qu'une fois.
        assert_eq!(
            focus(&[" Kubernetes ", "", "K8s", "Rust"]),
            ["Kubernetes", "Rust"]
        );
        assert_eq!(focus(&[&"é".repeat(80)]).len(), 1);
        for refused in [&["A", "B", "C", "D"][..], &[&"é".repeat(81)]] {
            let err = validate(refused).unwrap_err();
            assert!(err.details().unwrap().contains_key("focus_skills"));
        }
    }

    #[test]
    fn an_evaluation_saved_before_targeted_practice_is_still_readable() {
        let saved = serde_json::json!({
            "overall_score": 72,
            "verdict": "Prêt, avec quelques ajustements",
            "criteria": [],
            "per_question": [],
            "strengths": ["a"],
            "improvements": ["b"],
            "next_steps": ["c"]
        });
        let evaluation: Evaluation = serde_json::from_value(saved).unwrap();
        assert_eq!(evaluation.overall_score, 72);
        assert!(evaluation.skills.is_empty());
    }
}
