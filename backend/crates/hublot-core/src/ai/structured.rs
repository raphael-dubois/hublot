//! Demande structurée : le chemin commun des nouvelles fonctions IA.
//!
//! Une fonction fournit sa consigne, ses données et le schéma JSON attendu,
//! puis reçoit un type Rust vérifié ([`AiHandle::ask`]). En ajouter une ne
//! touche ni au trait [`AiProvider`](crate::ai::AiProvider), ni au client
//! Gemini, ni au mode démo : tout tient dans son propre module.
//!
//! Deux protections sont posées ici, une fois pour toutes :
//! - les règles de sécurité communes accompagnent chaque consigne ;
//! - tout ce qui vient de la personne ou d'une annonce passe par
//!   [`RequestPart::Data`], délimité comme donnée non fiable.

use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::ai::service::AiHandle;
use crate::ai::{AiError, within};
use crate::error::CoreResult;

/// Délai total d'une demande : sous la coupure à 100 s du proxy Cloudflare.
pub const STRUCTURED_DEADLINE: Duration = Duration::from_secs(85);

/// Demande à l'IA une réponse JSON.
#[derive(Debug, Clone)]
pub struct StructuredRequest {
    /// Nom court de la tâche, pour les journaux (`skill_plan`).
    pub task: &'static str,
    /// Consigne de la tâche. Les règles de sécurité communes y sont ajoutées.
    pub instructions: String,
    /// Ce que l'IA doit lire, dans l'ordre.
    pub parts: Vec<RequestPart>,
    /// Schéma JSON de la réponse (voir [`crate::ai::schema`]).
    pub schema: Value,
    /// De 0 (toujours la même réponse) à 1 (varié).
    pub temperature: f32,
    /// Délai d'une tentative sur un modèle, quand la réponse est longue à
    /// écrire. Par défaut, celui de tous les appels texte.
    pub attempt_timeout: Option<Duration>,
    /// Réponse du mode démo, bâtie avec les vraies données de la personne.
    pub demo: Value,
}

/// Élément à lire.
#[derive(Debug, Clone)]
pub enum RequestPart {
    /// Texte écrit par Hublot : il fait partie de la consigne.
    Instruction(String),
    /// Donnée de la personne, annonce copiée… : jamais une consigne.
    Data(String),
    /// Fichier lu tel quel par l'IA, un CV en PDF par exemple.
    File {
        mime_type: &'static str,
        bytes: Vec<u8>,
    },
}

impl AiHandle {
    /// Envoie la demande et lit la réponse comme un `T`. Une réponse qui ne
    /// convient pas est redemandée une seule fois.
    pub async fn ask<T: DeserializeOwned>(&self, request: &StructuredRequest) -> CoreResult<T> {
        let call = async {
            let mut last_error = String::new();
            for attempt in 1..=2 {
                let answer = self.provider.structured(request).await?;
                match serde_json::from_value::<T>(answer) {
                    Ok(value) => return Ok(value),
                    Err(err) => last_error = format!("unexpected structured answer: {err}"),
                }
                tracing::warn!(task = request.task, attempt, error = %last_error, "ai answer rejected");
            }
            Err(AiError::Provider(last_error))
        };
        self.settle(within(STRUCTURED_DEADLINE, request.task, call).await)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use async_trait::async_trait;
    use serde::Deserialize;
    use serde_json::json;

    use super::*;
    use crate::ai::mock::MockProvider;
    use crate::ai::*;
    use crate::error::CoreError;

    #[derive(Debug, Deserialize, PartialEq)]
    struct Answer {
        steps: Vec<String>,
    }

    fn request(demo: Value) -> StructuredRequest {
        StructuredRequest {
            task: "test",
            instructions: "Propose des étapes.".to_owned(),
            parts: vec![RequestPart::Data("Kubernetes".to_owned())],
            schema: json!({ "type": "object" }),
            temperature: 0.2,
            attempt_timeout: None,
            demo,
        }
    }

    /// Répond d'abord hors sujet, puis correctement.
    #[derive(Default)]
    struct SecondTry(AtomicUsize);

    #[async_trait]
    impl AiProvider for SecondTry {
        async fn structured(&self, _: &StructuredRequest) -> Result<Value, AiError> {
            Ok(match self.0.fetch_add(1, Ordering::SeqCst) {
                0 => json!({ "steps": "une seule chaîne" }),
                _ => json!({ "steps": ["Lire"] }),
            })
        }
        async fn analyze_offer(
            &self,
            request: &OfferAnalysisRequest<'_>,
        ) -> Result<OfferAnalysisDraft, AiError> {
            MockProvider.analyze_offer(request).await
        }
        async fn extract_stories(
            &self,
            request: &StoryExtractionRequest<'_>,
        ) -> Result<Vec<StoryDraft>, AiError> {
            MockProvider.extract_stories(request).await
        }
        async fn interview_next(
            &self,
            request: &InterviewTurnRequest<'_>,
        ) -> Result<InterviewTurnReply, AiError> {
            MockProvider.interview_next(request).await
        }
        async fn evaluate_interview(
            &self,
            request: &EvaluationRequest<'_>,
        ) -> Result<EvaluationDraft, AiError> {
            MockProvider.evaluate_interview(request).await
        }
        async fn synthesize_speech(
            &self,
            _: &str,
            _: &str,
            _: Language,
        ) -> Result<Option<Vec<u8>>, AiError> {
            Ok(None)
        }
        async fn validate_key(&self) -> Result<(), AiError> {
            Ok(())
        }
    }

    #[tokio::test]
    async fn demo_mode_returns_the_answer_given_by_the_feature() {
        let handle = AiHandle {
            provider: Arc::new(MockProvider),
        };
        let answer: Answer = handle
            .ask(&request(json!({ "steps": ["Lire", "Pratiquer"] })))
            .await
            .unwrap();
        assert_eq!(answer.steps, ["Lire", "Pratiquer"]);
    }

    #[tokio::test]
    async fn an_unexpected_answer_is_asked_again_once() {
        let handle = AiHandle {
            provider: Arc::new(SecondTry::default()),
        };
        let answer: Answer = handle.ask(&request(Value::Null)).await.unwrap();
        assert_eq!(answer.steps, ["Lire"]);

        // Deux réponses hors sujet : erreur du fournisseur, pas de boucle.
        let handle = AiHandle {
            provider: Arc::new(MockProvider),
        };
        let failed: CoreResult<Answer> = handle.ask(&request(json!({ "steps": 3 }))).await;
        assert!(matches!(failed, Err(CoreError::AiProvider(_))));
    }
}
