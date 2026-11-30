//! Fournisseur d'IA simulé : le **mode démo**.
//!
//! Utilisé quand `GEMINI_API_KEY` est vide, et dans les tests. Les réponses
//! sont **déterministes** (mêmes entrées → mêmes sorties), réalistes et en
//! français (ou en anglais si la langue demandée est `en`). Elles sont
//! construites à partir des données réelles de l'utilisateur (compétences,
//! offre, note), pour que la démonstration reste crédible sans aucune clé.

use async_trait::async_trait;

use crate::ai::context::keywords;
use crate::ai::{
    AiError, AiProvider, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use crate::domain::Language;

/// Compétences courantes repérées dans les offres pour simuler les « écarts ».
const KNOWN_SKILLS: &[&str] = &[
    "rust",
    "python",
    "java",
    "javascript",
    "typescript",
    "react",
    "vue",
    "angular",
    "node",
    "docker",
    "kubernetes",
    "terraform",
    "aws",
    "azure",
    "gcp",
    "sql",
    "postgresql",
    "mysql",
    "mongodb",
    "redis",
    "kafka",
    "git",
    "linux",
    "devops",
    "agile",
    "scrum",
    "api",
    "graphql",
    "excel",
    "power",
    "figma",
    "anglais",
    "english",
    "management",
    "comptabilité",
    "marketing",
    "seo",
    "vente",
    "négociation",
    "communication",
];

/// Fournisseur simulé, sans état.
#[derive(Debug, Clone, Copy, Default)]
pub struct MockProvider;

/// Choisit le texte français ou anglais.
fn tr(language: Language, fr: &str, en: &str) -> String {
    match language {
        Language::Fr => fr.to_owned(),
        Language::En => en.to_owned(),
    }
}

#[async_trait]
impl AiProvider for MockProvider {
    fn is_mock(&self) -> bool {
        true
    }

    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        let lang = request.language;
        let offer = format!(
            "{} {}",
            request.job_title,
            request.offer_text.unwrap_or_default()
        )
        .to_lowercase();

        let matched: Vec<&String> = request
            .profile_skills
            .iter()
            .filter(|skill| offer.contains(&skill.to_lowercase()))
            .collect();
        let offer_words = keywords(&offer);
        let gaps: Vec<String> = KNOWN_SKILLS
            .iter()
            .filter(|skill| offer_words.iter().any(|w| w == *skill))
            .filter(|skill| {
                !request
                    .profile_skills
                    .iter()
                    .any(|s| s.to_lowercase().contains(**skill))
            })
            .take(4)
            .map(|skill| skill.to_string())
            .collect();

        let score = (55 + 9 * matched.len() as i32 - 5 * gaps.len() as i32).clamp(35, 92);
        let job = request.job_title;
        let company = request.company;

        let mut strengths: Vec<String> = matched
            .iter()
            .take(4)
            .map(|skill| match lang {
                Language::Fr => {
                    format!("Votre compétence en {skill} correspond directement à l'offre.")
                }
                Language::En => format!("Your {skill} skills directly match the offer."),
            })
            .collect();
        if strengths.is_empty() {
            strengths.push(tr(
                lang,
                "Votre motivation pour ce poste et votre capacité d'apprentissage sont des atouts à mettre en avant.",
                "Your motivation for this role and your ability to learn are strengths to highlight.",
            ));
        }
        strengths.push(tr(
            lang,
            "Vos réalisations passées peuvent être racontées au format STAR pour convaincre.",
            "Your past achievements can be told in the STAR format to convince the recruiter.",
        ));

        let mut gap_texts: Vec<String> = gaps
            .iter()
            .map(|skill| match lang {
                Language::Fr => format!("L'offre mentionne {skill}, absent de votre profil : préparez une réponse honnête et un plan pour monter en compétence."),
                Language::En => format!("The offer mentions {skill}, which is missing from your profile: prepare an honest answer and a learning plan."),
            })
            .collect();
        if request.offer_text.is_none() {
            gap_texts.push(tr(
                lang,
                "Le texte de l'offre n'a pas été fourni : l'analyse repose seulement sur l'intitulé du poste.",
                "The job description was not provided: this analysis only relies on the job title.",
            ));
        }

        Ok(OfferAnalysisDraft {
            score,
            summary: match lang {
                Language::Fr => format!(
                    "Profil {} pour le poste de {job} chez {company} : {} compétence(s) de l'offre déjà maîtrisée(s), {} point(s) à préparer.",
                    if score >= 70 { "solide" } else { "partiellement adapté" },
                    matched.len(),
                    gap_texts.len()
                ),
                Language::En => format!(
                    "{} profile for the {job} position at {company}: {} skill(s) from the offer already mastered, {} point(s) to prepare.",
                    if score >= 70 { "Strong" } else { "Partially suitable" },
                    matched.len(),
                    gap_texts.len()
                ),
            },
            strengths,
            gaps: gap_texts,
            likely_questions: match lang {
                Language::Fr => vec![
                    format!("Pourquoi souhaitez-vous rejoindre {company} ?"),
                    format!("Qu'est-ce qui vous attire dans le poste de {job} ?"),
                    "Racontez-nous un projet dont vous êtes particulièrement fier.".to_owned(),
                    "Décrivez une difficulté technique ou relationnelle et la façon dont vous l'avez surmontée.".to_owned(),
                    "Où vous voyez-vous dans trois ans ?".to_owned(),
                ],
                Language::En => vec![
                    format!("Why do you want to join {company}?"),
                    format!("What attracts you to the {job} position?"),
                    "Tell us about a project you are particularly proud of.".to_owned(),
                    "Describe a technical or interpersonal difficulty and how you overcame it.".to_owned(),
                    "Where do you see yourself in three years?".to_owned(),
                ],
            },
            advice: vec![
                tr(lang, "Préparez deux ou trois histoires STAR chiffrées liées aux missions de l'offre.", "Prepare two or three quantified STAR stories linked to the offer's missions."),
                tr(lang, "Renseignez-vous sur l'entreprise : produit, clients, actualité récente.", "Research the company: product, customers, recent news."),
                tr(lang, "Entraînez-vous avec une simulation d'entretien dans Hublot.", "Practise with a mock interview in Hublot."),
            ],
        })
    }

    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        let lang = request.language;
        let paragraphs: Vec<&str> = request
            .note_content
            .split("\n\n")
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .collect();
        if paragraphs.is_empty() {
            return Ok(Vec::new());
        }
        // Une note longue en plusieurs paragraphes donne deux histoires.
        let chunks: Vec<&str> =
            if paragraphs.len() >= 2 && request.note_content.chars().count() > 400 {
                paragraphs.into_iter().take(2).collect()
            } else {
                vec![request.note_content.trim()]
            };

        let mut skills: Vec<String> = request.note_tags.to_vec();
        let words = keywords(request.note_content);
        for skill in KNOWN_SKILLS {
            if words.iter().any(|w| w == skill)
                && !skills.iter().any(|s| s.eq_ignore_ascii_case(skill))
            {
                skills.push((*skill).to_owned());
            }
        }
        skills.truncate(6);

        Ok(chunks
            .iter()
            .enumerate()
            .map(|(index, chunk)| {
                let sentences = split_sentences(chunk);
                let first = sentences.first().cloned().unwrap_or_default();
                let last = sentences.last().cloned().unwrap_or_default();
                let middle = if sentences.len() > 2 {
                    sentences[1..sentences.len() - 1].join(" ")
                } else {
                    chunk.to_string()
                };
                StoryDraft {
                    title: if index == 0 {
                        request.note_title.to_owned()
                    } else {
                        format!("{} (2)", request.note_title)
                    },
                    situation: first,
                    task: tr(
                        lang,
                        "Je devais faire avancer ce sujet et obtenir un résultat concret pour l'équipe.",
                        "I had to move this topic forward and deliver a concrete result for the team.",
                    ),
                    action: middle,
                    result: if sentences.len() > 1 {
                        last
                    } else {
                        tr(
                            lang,
                            "Résultat à préciser : ajoutez un chiffre (temps gagné, coût évité, satisfaction).",
                            "Result to specify: add a number (time saved, cost avoided, satisfaction).",
                        )
                    },
                    skills: skills.clone(),
                }
            })
            .collect())
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }
}

/// Découpe un texte en phrases (sur `.`, `!`, `?` et les retours à la ligne).
fn split_sentences(text: &str) -> Vec<String> {
    let mut sentences = Vec::new();
    let mut current = String::new();
    for c in text.chars() {
        if c == '\n' {
            push_sentence(&mut sentences, &mut current);
            continue;
        }
        current.push(c);
        if matches!(c, '.' | '!' | '?') {
            push_sentence(&mut sentences, &mut current);
        }
    }
    push_sentence(&mut sentences, &mut current);
    sentences
}

fn push_sentence(sentences: &mut Vec<String>, current: &mut String) {
    let sentence = current.trim();
    if !sentence.is_empty() {
        sentences.push(sentence.to_owned());
    }
    current.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer_request<'a>(skills: &'a [String], offer: Option<&'a str>) -> OfferAnalysisRequest<'a> {
        OfferAnalysisRequest {
            language: Language::Fr,
            context: "",
            company: "Acme",
            job_title: "Développeur backend Rust",
            offer_text: offer,
            profile_skills: skills,
        }
    }

    #[tokio::test]
    async fn offer_analysis_is_deterministic_and_grounded() {
        let skills = vec!["Rust".to_owned(), "PostgreSQL".to_owned()];
        let offer = Some("Nous cherchons un profil Rust et PostgreSQL, Kubernetes apprécié.");
        let first = MockProvider
            .analyze_offer(&offer_request(&skills, offer))
            .await
            .unwrap();
        let second = MockProvider
            .analyze_offer(&offer_request(&skills, offer))
            .await
            .unwrap();
        assert_eq!(first, second);
        assert!((0..=100).contains(&first.score));
        assert!(first.strengths.iter().any(|s| s.contains("Rust")));
        assert!(first.gaps.iter().any(|g| g.contains("kubernetes")));
        assert!(first.summary.contains("Acme"));
    }

    #[tokio::test]
    async fn long_notes_give_two_stories_and_short_ones_one() {
        let long = format!(
            "{}\n\n{}",
            "La base clients saturait chaque lundi. J'ai analysé les requêtes lentes. Le temps de réponse a été divisé par trois.".repeat(3),
            "Le déploiement prenait une heure. J'ai automatisé la CI avec Docker. Il prend maintenant dix minutes.".repeat(3)
        );
        let tags = vec!["postgres".to_owned()];
        let request = StoryExtractionRequest {
            language: Language::Fr,
            context: "",
            note_title: "Sprint 12",
            note_content: &long,
            note_tags: &tags,
        };
        let stories = MockProvider.extract_stories(&request).await.unwrap();
        assert_eq!(stories.len(), 2);
        assert!(stories[0].skills.contains(&"postgres".to_owned()));
        assert!(stories[1].skills.contains(&"docker".to_owned()));

        let short = StoryExtractionRequest {
            note_content: "J'ai animé la rétrospective.",
            ..request
        };
        assert_eq!(MockProvider.extract_stories(&short).await.unwrap().len(), 1);
    }
}
