//! Fournisseur Google Gemini, appelé via son API REST.
//!
//! - Endpoint : `POST {base}/models/{model}:generateContent`, clé dans l'en-tête
//!   `x-goog-api-key` (jamais dans l'URL, donc jamais dans les logs).
//! - Sortie structurée : `responseMimeType = application/json` + schéma JSON.
//!   La réponse est validée avec serde ; si elle est inexploitable, **un seul
//!   nouvel essai** est fait, puis on renvoie `AI_PROVIDER_ERROR`.
//! - Les noms des modèles viennent de la configuration (`GEMINI_TEXT_MODEL`,
//!   `GEMINI_TTS_MODEL`) : ils ne sont pas codés en dur ici.

use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use reqwest::StatusCode;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::ai::context::{render_exchanges, wrap_untrusted};
use crate::ai::{
    AiError, AiProvider, CandidateAnswer, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest, prompts, schema,
};
use crate::domain::Language;
use crate::interview::wav;

/// URL de base de l'API Gemini (version `v1beta`, celle des sorties structurées).
pub const DEFAULT_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";

/// Nombre maximal de caractères d'un corps d'erreur recopié dans les logs.
const ERROR_BODY_LOG_CHARS: usize = 300;

/// Modèles Gemini utilisés (issus de la configuration).
#[derive(Debug, Clone)]
pub struct GeminiModels {
    /// Modèle Flash multimodal (texte + audio en entrée).
    pub text: String,
    /// Modèle de synthèse vocale.
    pub tts: String,
}

/// Client Gemini lié à une clé API (celle de Hublot ou celle de l'utilisateur).
#[derive(Clone)]
pub struct GeminiProvider {
    http: reqwest::Client,
    api_key: String,
    models: GeminiModels,
    base_url: String,
}

impl GeminiProvider {
    /// Crée un fournisseur pour une clé et des modèles donnés.
    pub fn new(http: reqwest::Client, api_key: String, models: GeminiModels) -> Self {
        Self {
            http,
            api_key,
            models,
            base_url: DEFAULT_BASE_URL.to_owned(),
        }
    }

    /// Change l'URL de base (utile pour un proxy ou des tests).
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }

    /// Modèles configurés.
    pub fn models(&self) -> &GeminiModels {
        &self.models
    }

    /// Envoie une requête `generateContent` et renvoie la réponse brute.
    pub(crate) async fn generate(
        &self,
        model: &str,
        request: &GenerateRequest,
    ) -> Result<GenerateResponse, AiError> {
        let url = format!("{}/models/{model}:generateContent", self.base_url);
        let response = self
            .http
            .post(url)
            .header("x-goog-api-key", &self.api_key)
            .json(request)
            .send()
            .await
            .map_err(|err| AiError::Provider(format!("gemini request failed: {err}")))?;
        let status = response.status();
        if !status.is_success() {
            let body = response.text().await.unwrap_or_default();
            return Err(classify_error(status, &body));
        }
        response
            .json::<GenerateResponse>()
            .await
            .map_err(|err| AiError::Provider(format!("gemini response is not valid JSON: {err}")))
    }

    /// Appel texte → JSON structuré, désérialisé en `T`, avec un seul nouvel
    /// essai si la réponse ne respecte pas le schéma.
    pub(crate) async fn generate_json<T: DeserializeOwned>(
        &self,
        system: String,
        parts: Vec<Part>,
        json_schema: Value,
        temperature: f32,
    ) -> Result<T, AiError> {
        let request = GenerateRequest {
            system_instruction: Some(Content::system(system)),
            contents: vec![Content::user(parts)],
            generation_config: GenerationConfig {
                response_mime_type: Some("application/json"),
                response_json_schema: Some(json_schema),
                temperature: Some(temperature),
                ..GenerationConfig::default()
            },
        };
        let mut last_error = String::new();
        for attempt in 1..=2 {
            let response = self.generate(&self.models.text, &request).await?;
            match response.text().map(|text| serde_json::from_str::<T>(&text)) {
                Some(Ok(value)) => return Ok(value),
                Some(Err(err)) => last_error = format!("invalid structured output: {err}"),
                None => last_error = format!("empty answer ({})", response.finish_reason()),
            }
            tracing::warn!(attempt, error = %last_error, "gemini answer rejected");
        }
        Err(AiError::Provider(last_error))
    }
}

/// Classe une réponse HTTP en erreur : clé refusée ou erreur du fournisseur.
fn classify_error(status: StatusCode, body: &str) -> AiError {
    let key_rejected = matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
        || (status == StatusCode::BAD_REQUEST
            && (body.contains("API_KEY_INVALID") || body.contains("API key not valid")));
    if key_rejected {
        return AiError::KeyInvalid;
    }
    let excerpt: String = body.chars().take(ERROR_BODY_LOG_CHARS).collect();
    AiError::Provider(format!("gemini returned {status}: {excerpt}"))
}

/// Lit la fréquence dans un type MIME comme `audio/L16;codec=pcm;rate=24000`.
fn sample_rate_from_mime(mime_type: &str) -> Option<u32> {
    mime_type
        .split(';')
        .find_map(|part| part.trim().strip_prefix("rate="))
        .and_then(|rate| rate.trim().parse().ok())
}

#[async_trait]
impl AiProvider for GeminiProvider {
    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        self.generate_json(
            prompts::analyze_offer(request.language),
            vec![
                Part::text(request.context),
                Part::text(prompts::analyze_offer_request(request.language)),
            ],
            schema::offer_analysis(),
            0.4,
        )
        .await
    }

    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        #[derive(Deserialize)]
        struct Extraction {
            stories: Vec<StoryDraft>,
        }
        let extraction: Extraction = self
            .generate_json(
                prompts::extract_stories(request.language),
                vec![
                    Part::text(request.context),
                    Part::text(prompts::extract_stories_request(request.language)),
                ],
                schema::story_extraction(),
                0.3,
            )
            .await?;
        Ok(extraction.stories)
    }

    async fn interview_next(
        &self,
        request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        let setup = &request.setup;
        let (current_label, answer_label) = match setup.language {
            Language::Fr => ("Question en cours", "Réponse écrite du candidat"),
            Language::En => ("Current question", "Candidate's written answer"),
        };
        let mut parts = vec![Part::text(request.context)];
        if !request.history.is_empty() {
            parts.push(Part::text(wrap_untrusted(&render_exchanges(
                request.history,
                setup.language,
            ))));
        }
        if let Some(question) = request.current_question {
            parts.push(Part::text(wrap_untrusted(&format!(
                "{current_label} : {question}"
            ))));
        }
        match request.answer {
            // Un seul appel multimodal : l'audio part tel quel, en base64.
            Some(CandidateAnswer::Audio(bytes)) => parts.push(Part::InlineData {
                inline_data: Blob {
                    mime_type: "audio/wav".to_owned(),
                    data: BASE64.encode(bytes),
                },
            }),
            Some(CandidateAnswer::Text(text)) => {
                parts.push(Part::text(wrap_untrusted(&format!(
                    "{answer_label} : {text}"
                ))));
            }
            None => {}
        }
        parts.push(Part::text(prompts::interview_turn_request(
            setup.language,
            request.answer.is_some(),
            request.wants_next_question,
            request.next_index + 1,
            setup.question_count,
        )));
        self.generate_json(
            prompts::interviewer(setup),
            parts,
            schema::interview_turn(),
            0.7,
        )
        .await
    }

    async fn evaluate_interview(
        &self,
        request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        let language = request.setup.language;
        self.generate_json(
            prompts::evaluate(&request.setup, request.criteria),
            vec![
                Part::text(request.context),
                Part::text(wrap_untrusted(&render_exchanges(
                    request.exchanges,
                    language,
                ))),
                Part::text(prompts::evaluate_request(language)),
            ],
            schema::evaluation(request.criteria),
            0.2,
        )
        .await
    }

    async fn synthesize_speech(
        &self,
        text: &str,
        voice: &str,
        _language: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        // Le modèle TTS détecte la langue tout seul ; on n'envoie que le texte
        // à lire, pour une lecture exacte.
        let request = GenerateRequest {
            system_instruction: None,
            contents: vec![Content::user(vec![Part::text(text)])],
            generation_config: GenerationConfig {
                response_modalities: Some(vec!["AUDIO"]),
                speech_config: Some(json!({
                    "voiceConfig": { "prebuiltVoiceConfig": { "voiceName": voice } }
                })),
                ..GenerationConfig::default()
            },
        };
        let response = self.generate(&self.models.tts, &request).await?;
        let blob = response
            .inline_data()
            .ok_or_else(|| AiError::Provider("tts answer contains no audio".to_owned()))?;
        let bytes = BASE64
            .decode(&blob.data)
            .map_err(|err| AiError::Provider(format!("tts audio is not base64: {err}")))?;
        if bytes.starts_with(b"RIFF") {
            return Ok(Some(bytes));
        }
        // PCM brut 16 bits little-endian : on ajoute l'en-tête WAV.
        let sample_rate = sample_rate_from_mime(&blob.mime_type).unwrap_or(wav::TTS_SAMPLE_RATE);
        Ok(Some(wav::wrap_pcm16_mono(&bytes, sample_rate)))
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        // Appel gratuit et léger : lister un seul modèle.
        let url = format!("{}/models?pageSize=1", self.base_url);
        let response = self
            .http
            .get(url)
            .header("x-goog-api-key", &self.api_key)
            .send()
            .await
            .map_err(|err| AiError::Provider(format!("gemini request failed: {err}")))?;
        let status = response.status();
        if status.is_success() {
            return Ok(());
        }
        let body = response.text().await.unwrap_or_default();
        match classify_error(status, &body) {
            // Une clé mal formée renvoie un simple 400 : c'est aussi un refus.
            AiError::Provider(_) if status == StatusCode::BAD_REQUEST => Err(AiError::KeyInvalid),
            other => Err(other),
        }
    }
}

// --- Types de l'API REST (sous-ensemble utilisé par Hublot) ----------------

/// Corps de `generateContent`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerateRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_instruction: Option<Content>,
    pub contents: Vec<Content>,
    pub generation_config: GenerationConfig,
}

/// Message (système, utilisateur ou modèle) composé de parties.
#[derive(Debug, Serialize)]
pub(crate) struct Content {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<&'static str>,
    pub parts: Vec<Part>,
}

impl Content {
    fn system(text: String) -> Self {
        Self {
            role: None,
            parts: vec![Part::Text { text }],
        }
    }

    pub(crate) fn user(parts: Vec<Part>) -> Self {
        Self {
            role: Some("user"),
            parts,
        }
    }
}

/// Partie d'un message : texte ou données binaires en base64 (audio).
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub(crate) enum Part {
    Text {
        text: String,
    },
    InlineData {
        #[serde(rename = "inlineData")]
        inline_data: Blob,
    },
}

impl Part {
    pub(crate) fn text(text: impl Into<String>) -> Self {
        Self::Text { text: text.into() }
    }
}

/// Données binaires encodées en base64.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Blob {
    pub mime_type: String,
    pub data: String,
}

/// Paramètres de génération.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerationConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub response_mime_type: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub response_json_schema: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub response_modalities: Option<Vec<&'static str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speech_config: Option<Value>,
}

/// Réponse de `generateContent`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerateResponse {
    #[serde(default)]
    pub candidates: Vec<Candidate>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Candidate {
    pub content: Option<CandidateContent>,
    pub finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct CandidateContent {
    #[serde(default)]
    pub parts: Vec<CandidatePart>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CandidatePart {
    pub text: Option<String>,
    pub inline_data: Option<Blob>,
    /// Vrai pour les « pensées » des modèles qui raisonnent : à ignorer.
    #[serde(default)]
    pub thought: bool,
}

impl GenerateResponse {
    /// Texte de la première réponse (sans les parties « pensée »).
    pub(crate) fn text(&self) -> Option<String> {
        let parts = &self.candidates.first()?.content.as_ref()?.parts;
        let text: String = parts
            .iter()
            .filter(|part| !part.thought)
            .filter_map(|part| part.text.as_deref())
            .collect();
        (!text.trim().is_empty()).then_some(text)
    }

    /// Données binaires de la première réponse (audio de la synthèse vocale).
    pub(crate) fn inline_data(&self) -> Option<&Blob> {
        self.candidates
            .first()?
            .content
            .as_ref()?
            .parts
            .iter()
            .find_map(|part| part.inline_data.as_ref())
    }

    /// Raison de fin de génération (pour les logs).
    pub(crate) fn finish_reason(&self) -> String {
        self.candidates
            .first()
            .and_then(|c| c.finish_reason.clone())
            .unwrap_or_else(|| "no candidate".to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_uses_the_rest_field_names() {
        let request = GenerateRequest {
            system_instruction: Some(Content::system("sys".into())),
            contents: vec![Content::user(vec![Part::text("hello")])],
            generation_config: GenerationConfig {
                response_mime_type: Some("application/json"),
                response_json_schema: Some(serde_json::json!({ "type": "object" })),
                ..GenerationConfig::default()
            },
        };
        let json = serde_json::to_value(&request).unwrap();
        assert_eq!(json["systemInstruction"]["parts"][0]["text"], "sys");
        assert_eq!(json["contents"][0]["role"], "user");
        assert_eq!(
            json["generationConfig"]["responseMimeType"],
            "application/json"
        );
        assert!(json["generationConfig"].get("temperature").is_none());
    }

    #[test]
    fn response_text_skips_thoughts() {
        let response: GenerateResponse = serde_json::from_value(serde_json::json!({
            "candidates": [{ "content": { "parts": [
                { "text": "thinking...", "thought": true },
                { "text": "{\"ok\":true}" }
            ]}, "finishReason": "STOP" }]
        }))
        .unwrap();
        assert_eq!(response.text().as_deref(), Some("{\"ok\":true}"));
    }

    #[test]
    fn tts_sample_rate_is_read_from_the_mime_type() {
        assert_eq!(
            sample_rate_from_mime("audio/L16;codec=pcm;rate=24000"),
            Some(24_000)
        );
        assert_eq!(sample_rate_from_mime("audio/pcm"), None);
    }

    #[test]
    fn audio_parts_use_inline_data() {
        let part = Part::InlineData {
            inline_data: Blob {
                mime_type: "audio/wav".into(),
                data: "UklGRg==".into(),
            },
        };
        let json = serde_json::to_value(&part).unwrap();
        assert_eq!(json["inlineData"]["mimeType"], "audio/wav");
        assert_eq!(json["inlineData"]["data"], "UklGRg==");
    }

    #[test]
    fn invalid_key_errors_are_recognised() {
        assert!(matches!(
            classify_error(StatusCode::BAD_REQUEST, r#"{"reason":"API_KEY_INVALID"}"#),
            AiError::KeyInvalid
        ));
        assert!(matches!(
            classify_error(StatusCode::FORBIDDEN, ""),
            AiError::KeyInvalid
        ));
        assert!(matches!(
            classify_error(StatusCode::SERVICE_UNAVAILABLE, "overloaded"),
            AiError::Provider(_)
        ));
    }
}
