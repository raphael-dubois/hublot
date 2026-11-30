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
//! - [`context`] : construction du contexte de personnalisation ;
//! - [`prompts`] : prompts système (fichiers `prompts/fr` et `prompts/en`) ;
//! - [`schema`] : schémas JSON des sorties structurées ;
//! - [`service`] : choix du fournisseur (clé Hublot, clé perso, démo) et quota ;
//! - [`tasks`] : orchestration complète d'une action IA (quota → contexte →
//!   appel → enregistrement).

pub mod context;
pub mod gemini;
pub mod http;
pub mod mock;
pub mod prompts;
pub mod schema;
pub mod service;
pub mod tasks;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::domain::Language;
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

/// Fournisseur d'IA : opérations de haut niveau utilisées par Hublot.
///
/// Les méthodes sont asynchrones et l'objet est partagé entre requêtes
/// (`Arc<dyn AiProvider>`), d'où `Send + Sync` et `async_trait`.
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

    /// Vérifie la clé API par un appel peu coûteux (liste des modèles).
    async fn validate_key(&self) -> Result<(), AiError>;
}
