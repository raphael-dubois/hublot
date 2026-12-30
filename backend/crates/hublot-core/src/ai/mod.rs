//! Couche IA de Hublot.
//!
//! Tout passe par le trait [`AiProvider`], qui expose des opérations « métier »
//! de haut niveau (analyser une offre, extraire des histoires STAR…) plutôt
//! qu'un simple « envoie ce texte ». Implémentations :
//!
//! - [`gemini::GeminiProvider`] : API REST de Google Gemini (il n'existe pas de
//!   SDK officiel en Rust), sorties JSON structurées validées par serde ;
//! - [`mock::MockProvider`] : réponses déterministes en français, utilisées en
//!   **mode démo** (aucune clé) et dans les tests.
//!
//! **Futur `LocalProvider` (app desktop)** : il suffira d'implémenter ce même
//! trait au-dessus d'Ollama ou de llama.cpp (appel HTTP local sur
//! `localhost:11434`, ou bindings natifs), puis de le choisir dans
//! [`service::AiService::acquire`] quand `provider = local`. Le reste du code
//! (contexte, prompts, notation) est réutilisé tel quel.
//!
//! Sous-modules :
//! - [`certifications`] : conseils de certifications, choisies dans le catalogue ;
//! - [`context`] : construction du contexte de personnalisation ;
//! - [`cv_reading`] : lecture d'un CV en PDF, pour remplir le profil ;
//! - [`message_writing`] : lettre de motivation, relance et remerciement ;
//! - [`offer_comparison`] : avis sur deux candidatures ;
//! - [`offer_reading`] : lecture d'une annonce collée ;
//! - [`prompts`] : prompts système (fichiers `prompts/fr` et `prompts/en`) ;
//! - [`reply_guard`] : filet de sécurité sur les réponses de l'assistant ;
//! - [`schema`] : schémas JSON des sorties structurées ;
//! - [`service`] : choix du fournisseur (clé Hublot, clé perso, démo) et quota ;
//! - [`skill_plan`] : plan d'apprentissage d'une compétence ;
//! - [`structured`] : demande générique « consigne, données, schéma », pour les
//!   fonctions qui n'ont pas de méthode à elles dans le trait ;
//! - [`tasks`] : orchestration complète d'une action IA (quota → contexte →
//!   appel → enregistrement).

pub mod assistant;
pub mod certifications;
pub mod context;
pub mod cv_reading;
pub mod gemini;
pub mod http;
pub mod message_writing;
pub mod mock;
pub mod offer_comparison;
pub mod offer_reading;
pub mod prompts;
pub mod reply_guard;
pub mod routing;
pub mod schema;
pub mod service;
pub mod skill_plan;
pub mod structured;
pub mod tasks;

use std::future::Future;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use self::structured::StructuredRequest;

use crate::domain::interview::Interviewer;
use crate::domain::{
    AssistantPage, AssistantRole, CriterionKey, Language, MockDifficulty, MockKind, SkillImportance,
};
use crate::error::CoreError;

/// Échec d'un appel au fournisseur d'IA.
#[derive(Debug, thiserror::Error)]
pub enum AiError {
    /// La clé API a été refusée par le fournisseur.
    #[error("api key rejected by the provider")]
    KeyInvalid,
    /// Erreur réseau, réponse HTTP en erreur ou réponse inexploitable.
    #[error("ai provider error: {0}")]
    Provider(String),
}

impl From<AiError> for CoreError {
    fn from(err: AiError) -> Self {
        match err {
            AiError::KeyInvalid => CoreError::AiKeyInvalid,
            AiError::Provider(detail) => CoreError::AiProvider(detail),
        }
    }
}

/// Exécute un appel à l'IA dans un délai donné et journalise sa durée.
/// Au-delà du délai, l'appel est abandonné (la requête HTTP sortante est
/// annulée) et devient une erreur du fournisseur.
pub(crate) async fn within<T>(
    deadline: Duration,
    step: &'static str,
    call: impl Future<Output = Result<T, AiError>>,
) -> Result<T, AiError> {
    let started = Instant::now();
    let result = tokio::time::timeout(deadline, call)
        .await
        .unwrap_or_else(|_| {
            Err(AiError::Provider(format!(
                "{step} timed out after {}s",
                deadline.as_secs()
            )))
        });
    tracing::info!(
        step,
        elapsed_ms = started.elapsed().as_millis(),
        ok = result.is_ok(),
        "ai call finished"
    );
    result
}

/// Demande d'analyse d'une offre par rapport au profil.
#[derive(Debug, Clone)]
pub struct OfferAnalysisRequest<'a> {
    pub language: Language,
    /// Contexte de personnalisation déjà délimité (donnée non fiable).
    pub context: &'a str,
    pub company: &'a str,
    pub job_title: &'a str,
    pub offer_text: Option<&'a str>,
    pub profile_skills: &'a [String],
    /// Noms des compétences déjà suivies, à reprendre tels quels : la même
    /// compétence garde ainsi un seul nom d'une annonce à l'autre.
    pub known_skills: &'a [String],
}

/// Analyse renvoyée par l'IA (le backend ajoute la date et borne le score).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OfferAnalysisDraft {
    pub score: i32,
    pub summary: String,
    pub strengths: Vec<String>,
    pub gaps: Vec<String>,
    pub likely_questions: Vec<String>,
    pub advice: Vec<String>,
    #[serde(default)]
    pub skills: Vec<OfferSkillDraft>,
}

/// Compétence demandée par l'offre, telle que l'IA la nomme.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OfferSkillDraft {
    pub name: String,
    pub importance: SkillImportance,
    pub covered: bool,
}

/// Demande d'extraction d'histoires STAR depuis une note (jamais privée).
#[derive(Debug, Clone)]
pub struct StoryExtractionRequest<'a> {
    pub language: Language,
    /// Contexte de personnalisation déjà délimité (donnée non fiable).
    pub context: &'a str,
    pub note_title: &'a str,
    pub note_content: &'a str,
    pub note_tags: &'a [String],
}

/// Histoire STAR proposée par l'IA (pas encore enregistrée).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoryDraft {
    pub title: String,
    pub situation: String,
    pub task: String,
    pub action: String,
    pub result: String,
    #[serde(default)]
    pub skills: Vec<String>,
}

/// Paramètres fixes d'une simulation, transmis à chaque appel.
#[derive(Debug, Clone)]
pub struct InterviewSetup<'a> {
    pub kind: MockKind,
    pub difficulty: MockDifficulty,
    pub language: Language,
    pub question_count: i32,
    pub target_round: i32,
    pub interviewer: &'a Interviewer,
    /// Nom affiché du candidat (utilisé par le mode démo pour l'accueil).
    pub candidate_name: &'a str,
    /// Compétences visées. Leurs noms viennent de la personne : ils partent dans
    /// le contexte, jamais dans une consigne, qui les désigne par leur numéro.
    pub focus_skills: &'a [String],
}

/// Un échange déjà terminé (question posée, réponse transcrite).
#[derive(Debug, Clone)]
pub struct Exchange<'a> {
    pub index: i32,
    pub question: &'a str,
    pub answer: &'a str,
}

/// Réponse du candidat : fichier WAV (oral) ou texte (secours clavier).
#[derive(Debug, Clone, Copy)]
pub enum CandidateAnswer<'a> {
    Audio(&'a [u8]),
    Text(&'a str),
}

/// Un tour de simulation : transcrire la réponse et préparer la suite.
#[derive(Debug, Clone)]
pub struct InterviewTurnRequest<'a> {
    pub setup: InterviewSetup<'a>,
    /// Contexte de personnalisation déjà délimité (donnée non fiable).
    pub context: &'a str,
    /// Échanges précédents, dans l'ordre.
    pub history: &'a [Exchange<'a>],
    /// Question à laquelle le candidat répond (`None` pour l'accueil).
    pub current_question: Option<&'a str>,
    /// Réponse du candidat (`None` pour l'accueil).
    pub answer: Option<CandidateAnswer<'a>>,
    /// Index (à partir de 0) de la question à produire.
    pub next_index: i32,
    /// `false` quand le candidat vient de répondre à la dernière question.
    pub wants_next_question: bool,
}

/// Réponse de l'IA pour un tour (un seul appel multimodal).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct InterviewTurnReply {
    /// Transcription de la réponse orale (vide pour l'accueil).
    #[serde(default)]
    pub transcript: String,
    /// Question suivante (vide s'il n'y en a pas).
    #[serde(default)]
    pub next_question: String,
    /// Note interne courte, jamais exposée par l'API.
    #[serde(default)]
    pub interviewer_note: String,
}

/// Demande d'évaluation finale d'une simulation.
#[derive(Debug, Clone)]
pub struct EvaluationRequest<'a> {
    pub setup: InterviewSetup<'a>,
    /// Contexte de personnalisation déjà délimité (donnée non fiable).
    pub context: &'a str,
    /// Questions posées et réponses transcrites.
    pub exchanges: &'a [Exchange<'a>],
    /// Critères à noter (grille fixe selon le type).
    pub criteria: &'a [CriterionKey],
}

/// Note d'un critère proposée par l'IA.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CriterionDraft {
    pub key: CriterionKey,
    pub score: i32,
    pub comment: String,
}

/// Retour sur une question proposé par l'IA.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QuestionDraft {
    pub index: i32,
    pub answer_summary: String,
    pub score: i32,
    pub feedback: String,
    pub better_answer: String,
}

/// Note d'une compétence visée proposée par l'IA.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SkillDraft {
    /// Sa place dans la liste, à partir de 1.
    pub number: i32,
    pub score: i32,
    pub comment: String,
}

/// Évaluation proposée par l'IA (le backend calcule score global et verdict).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EvaluationDraft {
    pub criteria: Vec<CriterionDraft>,
    pub per_question: Vec<QuestionDraft>,
    pub strengths: Vec<String>,
    pub improvements: Vec<String>,
    pub next_steps: Vec<String>,
    #[serde(default)]
    pub skills: Vec<SkillDraft>,
}

/// Fournisseur d'IA : opérations de haut niveau utilisées par Hublot.
///
/// Les méthodes sont asynchrones et l'objet est partagé entre requêtes
/// (`Arc<dyn AiProvider>`), d'où `Send + Sync` et `async_trait`.
/// Un message de la conversation avec Hublot AI, l'assistant.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssistantTurn {
    pub role: AssistantRole,
    pub text: String,
}

/// Demande de réponse à Hublot AI, l'assistant.
#[derive(Debug, Clone)]
pub struct AssistantRequest<'a> {
    /// Prompt système complet : consignes, page ouverte et contexte (bloc de
    /// données non fiables).
    pub system: &'a str,
    /// Page ouverte (le mode démo s'en sert pour choisir sa réponse).
    pub page: AssistantPage,
    /// Prénom de la personne (mode démo).
    pub display_name: &'a str,
    /// Conversation récente, du plus ancien au plus récent ; le dernier
    /// message est la question de la personne.
    pub history: &'a [AssistantTurn],
}

/// Morceaux de réponse envoyés au fil de l'eau, pour l'affichage progressif.
pub type DeltaSender = tokio::sync::mpsc::UnboundedSender<String>;

#[async_trait]
pub trait AiProvider: Send + Sync {
    /// Vrai pour le fournisseur simulé (mode démo).
    fn is_mock(&self) -> bool {
        false
    }

    /// Analyse l'adéquation entre le profil et une offre.
    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError>;

    /// Transforme une note du journal de bord en 0 à 3 histoires STAR.
    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError>;

    /// Un tour de simulation : transcrit la réponse (audio ou texte) et
    /// produit la question suivante, en un seul appel.
    async fn interview_next(
        &self,
        request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError>;

    /// Évalue une simulation terminée selon la grille fournie.
    async fn evaluate_interview(
        &self,
        request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError>;

    /// Synthèse vocale d'une question : fichier WAV complet, ou `None` quand
    /// le fournisseur ne produit pas d'audio (le navigateur lira le texte).
    async fn synthesize_speech(
        &self,
        text: &str,
        voice: &str,
        language: Language,
    ) -> Result<Option<Vec<u8>>, AiError>;

    /// Vérifie la clé API par un appel peu coûteux (liste des modèles).
    async fn validate_key(&self) -> Result<(), AiError>;

    /// Répond à la personne dans la colonne Hublot, en envoyant chaque
    /// morceau de texte dès qu'il arrive, puis renvoie la réponse complète.
    /// Si l'écran se ferme, les envois échouent sans erreur et la réponse est
    /// tout de même renvoyée (elle est enregistrée dans l'historique).
    async fn assistant_reply(
        &self,
        request: &AssistantRequest<'_>,
        deltas: &DeltaSender,
    ) -> Result<String, AiError> {
        let _ = (request, deltas);
        Err(AiError::Provider(
            "this provider cannot answer in the assistant column".to_owned(),
        ))
    }

    /// Répond en JSON à une demande générique (voir [`structured`]).
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        let _ = request;
        Err(AiError::Provider(
            "this provider cannot answer structured requests".to_owned(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn within_returns_the_answer_of_a_fast_call() {
        let result = within(Duration::from_secs(5), "test", async {
            Ok::<_, AiError>(42)
        })
        .await;
        assert_eq!(result.unwrap(), 42);
    }

    #[tokio::test]
    async fn within_turns_a_slow_call_into_a_provider_error() {
        let slow = async {
            tokio::time::sleep(Duration::from_secs(30)).await;
            Ok::<_, AiError>(())
        };
        let result = within(Duration::from_millis(20), "test", slow).await;
        match result {
            Err(AiError::Provider(detail)) => assert!(detail.contains("timed out"), "{detail}"),
            other => panic!("expected a timeout, got {other:?}"),
        }
    }
}
