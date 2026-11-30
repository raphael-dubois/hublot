//! Prompts système, rédigés dans des fichiers Markdown lisibles
//! (`src/ai/prompts/fr/*.md` et `src/ai/prompts/en/*.md`) et embarqués dans le
//! binaire à la compilation (`include_str!`).
//!
//! Chaque prompt système = consigne métier + bloc de sécurité commun
//! (données non fiables délimitées, instructions à ignorer).

use crate::domain::Language;

/// Bloc de sécurité contre l'injection de prompt.
fn safety(language: Language) -> &'static str {
    match language {
        Language::Fr => include_str!("prompts/fr/safety.md"),
        Language::En => include_str!("prompts/en/safety.md"),
    }
}

/// Assemble la consigne métier et le bloc de sécurité.
fn compose(task: &str, language: Language) -> String {
    format!("{}\n\n{}", task.trim_end(), safety(language).trim_end())
}

/// Analyse d'une offre par rapport au profil.
pub fn analyze_offer(language: Language) -> String {
    compose(
        match language {
            Language::Fr => include_str!("prompts/fr/analyze_offer.md"),
            Language::En => include_str!("prompts/en/analyze_offer.md"),
        },
        language,
    )
}

/// Extraction d'histoires STAR depuis une note du journal.
pub fn extract_stories(language: Language) -> String {
    compose(
        match language {
            Language::Fr => include_str!("prompts/fr/extract_stories.md"),
            Language::En => include_str!("prompts/en/extract_stories.md"),
        },
        language,
    )
}

/// Consigne finale du message utilisateur, placée **après** le bloc de
/// données (les données non fiables ne sont jamais concaténées à la consigne).
pub fn analyze_offer_request(language: Language) -> &'static str {
    match language {
        Language::Fr => {
            "Analyse l'adéquation entre le profil et l'offre décrits dans les données ci-dessus."
        }
        Language::En => {
            "Analyse the fit between the profile and the offer described in the data above."
        }
    }
}

/// Consigne finale pour l'extraction STAR.
pub fn extract_stories_request(language: Language) -> &'static str {
    match language {
        Language::Fr => {
            "Extrais les histoires STAR de la note du journal fournie dans les données ci-dessus."
        }
        Language::En => {
            "Extract the STAR stories from the journal note provided in the data above."
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_system_prompt_carries_the_safety_rules() {
        for language in Language::ALL {
            for prompt in [analyze_offer(*language), extract_stories(*language)] {
                assert!(prompt.contains("<<<USER_DATA>>>"), "{language}");
                assert!(prompt.contains("<<<END_USER_DATA>>>"), "{language}");
            }
        }
        assert!(analyze_offer(Language::Fr).contains("Rédige en français"));
        assert!(analyze_offer(Language::En).contains("Write in English"));
    }
}
