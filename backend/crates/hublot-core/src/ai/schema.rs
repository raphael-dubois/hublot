//! Schémas JSON (format JSON Schema) imposés aux réponses de Gemini.
//!
//! Gemini les reçoit dans `generationConfig.responseJsonSchema` avec
//! `responseMimeType: application/json` : la réponse est alors un JSON qui
//! respecte la structure. Le backend la valide quand même avec serde.

use serde_json::{Value, json};

fn string_list(min: u32, max: u32) -> Value {
    json!({ "type": "array", "items": { "type": "string" }, "minItems": min, "maxItems": max })
}

/// Réponse de `analyze_offer` (voir `OfferAnalysisDraft`).
pub fn offer_analysis() -> Value {
    json!({
        "type": "object",
        "properties": {
            "score": { "type": "integer", "minimum": 0, "maximum": 100 },
            "summary": { "type": "string" },
            "strengths": string_list(1, 6),
            "gaps": string_list(0, 6),
            "likely_questions": string_list(3, 8),
            "advice": string_list(2, 6)
        },
        "required": ["score", "summary", "strengths", "gaps", "likely_questions", "advice"]
    })
}

/// Réponse de `extract_stories` : `{ "stories": [StoryDraft, …] }`.
pub fn story_extraction() -> Value {
    json!({
        "type": "object",
        "properties": {
            "stories": {
                "type": "array",
                "maxItems": 3,
                "items": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "situation": { "type": "string" },
                        "task": { "type": "string" },
                        "action": { "type": "string" },
                        "result": { "type": "string" },
                        "skills": string_list(0, 6)
                    },
                    "required": ["title", "situation", "task", "action", "result", "skills"]
                }
            }
        },
        "required": ["stories"]
    })
}
