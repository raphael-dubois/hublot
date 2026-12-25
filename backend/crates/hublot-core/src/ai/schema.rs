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
            "advice": string_list(2, 6),
            "skills": {
                "type": "array",
                "maxItems": 15,
                "items": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "importance": { "type": "string", "enum": ["required", "nice_to_have"] },
                        "covered": { "type": "boolean" }
                    },
                    "required": ["name", "importance", "covered"]
                }
            }
        },
        "required": ["score", "summary", "strengths", "gaps", "likely_questions", "advice", "skills"]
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

/// Réponse de `interview_next` (voir `InterviewTurnReply`).
pub fn interview_turn() -> Value {
    json!({
        "type": "object",
        "properties": {
            "transcript": { "type": "string" },
            "next_question": { "type": "string" },
            "interviewer_note": { "type": "string" }
        },
        "required": ["transcript", "next_question", "interviewer_note"]
    })
}

/// Réponse de `evaluate_interview` : seuls les critères demandés sont permis, et
/// `skills` n'apparaît que si la simulation vise des compétences.
pub fn evaluation(criteria: &[crate::domain::CriterionKey], focus_count: usize) -> Value {
    let keys: Vec<&str> = criteria.iter().map(|key| key.as_str()).collect();
    let mut schema = json!({
        "type": "object",
        "properties": {
            "criteria": {
                "type": "array",
                "minItems": keys.len(),
                "maxItems": keys.len(),
                "items": {
                    "type": "object",
                    "properties": {
                        "key": { "type": "string", "enum": keys },
                        "score": { "type": "integer", "minimum": 0, "maximum": 100 },
                        "comment": { "type": "string" }
                    },
                    "required": ["key", "score", "comment"]
                }
            },
            "per_question": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "index": { "type": "integer", "minimum": 0 },
                        "answer_summary": { "type": "string" },
                        "score": { "type": "integer", "minimum": 0, "maximum": 100 },
                        "feedback": { "type": "string" },
                        "better_answer": { "type": "string" }
                    },
                    "required": ["index", "answer_summary", "score", "feedback", "better_answer"]
                }
            },
            "strengths": string_list(1, 5),
            "improvements": string_list(1, 5),
            "next_steps": string_list(1, 5)
        },
        "required": ["criteria", "per_question", "strengths", "improvements", "next_steps"]
    });
    if focus_count > 0 {
        schema["properties"]["skills"] = json!({
            "type": "array",
            "maxItems": focus_count,
            "items": {
                "type": "object",
                "properties": {
                    "number": { "type": "integer", "minimum": 1, "maximum": focus_count },
                    "score": { "type": "integer", "minimum": 0, "maximum": 100 },
                    "comment": { "type": "string" }
                },
                "required": ["number", "score", "comment"]
            }
        });
        if let Some(required) = schema["required"].as_array_mut() {
            required.push("skills".into());
        }
    }
    schema
}
