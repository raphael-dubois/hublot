//! Comparaison de deux candidatures (`POST /api/applications/compare`) : laquelle
//! convient le mieux à la personne, critère par critère, et ce qu'il reste à
//! demander avant de choisir.
//!
//! L'IA désigne une annonce par sa place (« first », « second »), jamais par un
//! identifiant : [`ComparisonDraft::clean`] fait le lien. Elle a le droit de ne
//! pas choisir, et une préférence qu'aucun critère n'appuie n'est pas gardée.

mod demo;

use std::fmt::Write;

use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::ai::context::{ContextSources, contract_label, excerpt};
use crate::ai::reply_guard;
use crate::ai::service::AiService;
use crate::ai::structured::{RequestPart, StructuredRequest};
use crate::domain::application::{Application, MatchAnalysis};
use crate::domain::offer_comparison::{ComparisonPoint, OfferComparison, OfferPair};
use crate::domain::profile::Profile;
use crate::domain::skill::skill_key;
use crate::domain::{Language, RemotePolicy, SkillImportance};
use crate::error::{CoreError, CoreResult};
use crate::repo;

const MIN_POINTS: usize = 3;
const MAX_POINTS: usize = 7;
const MAX_QUESTIONS: usize = 5;
/// Longueurs gardées de la réponse (caractères).
const TOPIC_MAX: usize = 60;
const TEXT_MAX: usize = 600;
const QUESTION_MAX: usize = 300;
/// Longueur gardée de chaque annonce (caractères).
const OFFER_CHARS: usize = 12_000;

/// Réponse attendue de l'IA.
#[derive(Debug, Deserialize)]
struct ComparisonDraft {
    points: Vec<PointDraft>,
    preferred: Choice,
    questions: Vec<String>,
    summary: String,
}

#[derive(Debug, Deserialize)]
struct PointDraft {
    topic: String,
    comment: String,
    preferred: Choice,
}

/// Une annonce, désignée par sa place dans la demande.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Choice {
    First,
    Second,
    None,
}

/// Compare deux candidatures et enregistre l'avis, à la place du précédent.
pub async fn compare(
    pool: &PgPool,
    ai: &AiService,
    user_id: Uuid,
    pair: OfferPair,
) -> CoreResult<OfferComparison> {
    // L'heure de la lecture, pas celle de la réponse : une candidature modifiée
    // pendant que l'IA écrit rend déjà cet avis périmé.
    let compared_at = OffsetDateTime::now_utc();
    let first = repo::applications::get(pool, user_id, pair.first).await?;
    let second = repo::applications::get(pool, user_id, pair.second).await?;
    // Le profil suffit : la compatibilité de chaque annonce tient déjà compte des
    // réalisations.
    let sources = ContextSources {
        profile: Some(repo::profiles::get(pool, user_id).await?),
        ..ContextSources::default()
    };
    repo::storage::ensure_room(pool, user_id).await?;

    let handle = ai.acquire(pool, user_id).await?;
    let draft: ComparisonDraft = handle.ask(&request(&sources, &first, &second)).await?;
    let comparison = draft.clean(&first, &second, compared_at)?;
    repo::offer_comparisons::save(pool, user_id, &comparison).await?;
    repo::offer_comparisons::get(pool, user_id, pair)
        .await?
        .ok_or(CoreError::NotFound)
}

fn request(
    sources: &ContextSources,
    first: &Application,
    second: &Application,
) -> StructuredRequest {
    let profile = sources.profile.as_ref();
    let sought = profile.map_or(&[][..], |profile| &profile.contract_types);
    let owned = owned_skills(profile);
    let choice = json!({ "type": "string", "enum": ["first", "second", "none"] });
    StructuredRequest {
        task: "offer_comparison",
        instructions: include_str!("prompts/fr/compare_offers.md").to_owned(),
        // L'étiquette de chaque annonce est écrite par Hublot, hors des données :
        // une annonce piégée ne peut pas se faire passer pour l'autre.
        parts: vec![
            RequestPart::Data(sources.render(Language::Fr)),
            RequestPart::Instruction("Première annonce (first) :".to_owned()),
            RequestPart::Data(describe(first, &owned)),
            RequestPart::Instruction("Seconde annonce (second) :".to_owned()),
            RequestPart::Data(describe(second, &owned)),
            RequestPart::Instruction(
                "Compare ces deux annonces pour la personne décrite au début.".to_owned(),
            ),
        ],
        schema: json!({
            "type": "object",
            "properties": {
                "points": {
                    "type": "array",
                    "minItems": MIN_POINTS,
                    "maxItems": MAX_POINTS,
                    "items": {
                        "type": "object",
                        "properties": {
                            "topic": { "type": "string" },
                            "comment": { "type": "string" },
                            "preferred": choice
                        },
                        "required": ["topic", "comment", "preferred"]
                    }
                },
                "preferred": choice,
                "questions": {
                    "type": "array",
                    "maxItems": MAX_QUESTIONS,
                    "items": { "type": "string" }
                },
                "summary": { "type": "string" }
            },
            "required": ["points", "preferred", "questions", "summary"]
        }),
        temperature: 0.3,
        attempt_timeout: None,
        demo: demo::compare(first, second, sought),
    }
}

/// Clés des compétences du profil.
fn owned_skills(profile: Option<&Profile>) -> Vec<String> {
    profile
        .iter()
        .flat_map(|profile| &profile.skills)
        .map(|name| skill_key(name))
        .collect()
}

/// Les deux annonces et l'avis déjà donné, pour l'assistant ouvert à côté de la
/// comparaison. Une candidature supprimée, ou d'un autre compte, est ignorée.
pub(crate) async fn describe_pair(
    pool: &PgPool,
    user_id: Uuid,
    pair: OfferPair,
    profile: Option<&Profile>,
) -> CoreResult<String> {
    let owned = owned_skills(profile);
    let mut out = String::new();
    for id in [pair.first, pair.second] {
        if let Ok(offer) = repo::applications::get(pool, user_id, id).await {
            let _ = writeln!(out, "\n## Annonce comparée\n{}", describe(&offer, &owned));
        }
    }
    let opinion = repo::offer_comparisons::get(pool, user_id, pair).await?;
    if let Some(opinion) = opinion.filter(|opinion| !opinion.outdated) {
        let _ = writeln!(out, "\n## Avis déjà donné par Hublot\n{}", opinion.summary);
        for point in &opinion.points {
            let _ = writeln!(out, "- {} : {}", point.topic, point.comment);
        }
    }
    Ok(out)
}

/// Une annonce telle que l'IA la lit. Ce qui manque est écrit « non précisé » :
/// elle doit le dire, pas le deviner. `owned` : clés des compétences du profil.
fn describe(offer: &Application, owned: &[String]) -> String {
    const UNKNOWN: &str = "non précisé";
    let mut out = String::new();
    for (label, value) in [
        ("Entreprise", offer.company.as_str()),
        ("Poste", &offer.job_title),
        (
            "Contrat",
            offer
                .contract_type
                .map_or(UNKNOWN, |contract| contract_label(contract, Language::Fr)),
        ),
        ("Lieu", offer.location.as_deref().unwrap_or(UNKNOWN)),
        (
            "Télétravail",
            offer.remote_policy.map_or(UNKNOWN, remote_label),
        ),
        ("Salaire", offer.salary.as_deref().unwrap_or(UNKNOWN)),
    ] {
        let _ = writeln!(out, "- {label} : {value}");
    }
    if let Some(analysis) = &offer.match_analysis {
        describe_analysis(&mut out, analysis, offer.analysis_todo, owned);
    }
    let text = offer.offer_text.as_deref().unwrap_or(UNKNOWN);
    let _ = writeln!(
        out,
        "\n## Texte de l'annonce\n{}",
        excerpt(text, OFFER_CHARS)
    );
    out
}

/// La compatibilité et les compétences demandées, avec ce que la personne possède
/// aujourd'hui. Les phrases de l'analyse ne partent pas : elles citent parfois une
/// réalisation dont la note est devenue privée depuis.
fn describe_analysis(out: &mut String, analysis: &MatchAnalysis, stale: bool, owned: &[String]) {
    let title = if stale {
        "Analyse d'une version précédente de l'annonce"
    } else {
        "Analyse de l'annonce"
    };
    let _ = writeln!(out, "\n## {title}");
    let _ = writeln!(
        out,
        "- Compatibilité avec le profil : {} sur 100",
        analysis.score
    );
    let skills: Vec<String> = analysis
        .skills
        .iter()
        .map(|skill| {
            let importance = match skill.importance {
                SkillImportance::Required => "exigée",
                SkillImportance::NiceToHave => "un plus",
            };
            let level = if skill.covered || owned.contains(&skill.key) {
                "déjà acquise"
            } else {
                "à développer"
            };
            format!("{} ({importance}, {level})", skill.name)
        })
        .collect();
    let _ = writeln!(out, "- Compétences demandées : {}", skills.join(", "));
}

/// Libellé lisible d'une politique de télétravail.
fn remote_label(policy: RemotePolicy) -> &'static str {
    match policy {
        RemotePolicy::Onsite => "sur site",
        RemotePolicy::Hybrid => "hybride",
        RemotePolicy::Remote => "télétravail complet",
    }
}

impl ComparisonDraft {
    /// Vérifie et borne la réponse, puis rend son identifiant à chaque annonce.
    fn clean(
        self,
        first: &Application,
        second: &Application,
        compared_at: OffsetDateTime,
    ) -> CoreResult<OfferComparison> {
        let names = proper_names(first, second);
        let text = |text: &str, max: usize| reply_guard::clean_line(text, &names, max);
        let id_of = |choice: Choice| match choice {
            Choice::First => Some(first.id),
            Choice::Second => Some(second.id),
            Choice::None => None,
        };

        let points: Vec<ComparisonPoint> = self
            .points
            .iter()
            .map(|point| ComparisonPoint {
                topic: text(&point.topic, TOPIC_MAX),
                preferred_id: id_of(point.preferred),
                comment: text(&point.comment, TEXT_MAX),
            })
            .filter(|point| !point.topic.is_empty() && !point.comment.is_empty())
            .take(MAX_POINTS)
            .collect();
        let summary = text(&self.summary, TEXT_MAX);
        if points.len() < MIN_POINTS || summary.is_empty() {
            return Err(CoreError::AiProvider(format!(
                "offer comparison with {} usable points and a summary of {} characters",
                points.len(),
                summary.len()
            )));
        }
        // Une préférence qu'aucun critère n'appuie n'en est pas une.
        let preferred_id = id_of(self.preferred)
            .filter(|id| points.iter().any(|point| point.preferred_id == Some(*id)));

        Ok(OfferComparison {
            first_id: first.id,
            second_id: second.id,
            preferred_id,
            summary,
            points,
            questions: self
                .questions
                .iter()
                .map(|question| text(question, QUESTION_MAX))
                .filter(|question| !question.is_empty())
                .take(MAX_QUESTIONS)
                .collect(),
            outdated: false,
            compared_at,
        })
    }
}

/// Entreprises et compétences des deux annonces : l'avis les cite, et certaines
/// ressemblent à une adresse web (« Booking.com », « Socket.io »).
fn proper_names<'a>(first: &'a Application, second: &'a Application) -> Vec<&'a str> {
    let mut names = Vec::new();
    for offer in [first, second] {
        names.push(offer.company.as_str());
        if let Some(analysis) = &offer.match_analysis {
            names.extend(analysis.skills.iter().map(|skill| skill.name.as_str()));
        }
    }
    names
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;
    use crate::domain::ApplicationStatus;
    use crate::domain::application::OfferSkill;

    /// Annonce sans autre information que son entreprise et son texte.
    pub(super) fn offer(id: u128, company: &str) -> Application {
        Application {
            id: Uuid::from_u128(id),
            company: company.to_owned(),
            job_title: "Développeuse backend".to_owned(),
            contract_type: None,
            source: None,
            offer_url: None,
            offer_text: Some(format!("{company} recrute.")),
            location: None,
            remote_policy: None,
            salary: None,
            status: ApplicationStatus::Applied,
            applied_at: None,
            follow_up_at: None,
            notes: Some("Le salaire se négocie.".to_owned()),
            match_analysis: None,
            analysis_todo: true,
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        }
    }

    pub(super) fn analysis(score: i32) -> MatchAnalysis {
        MatchAnalysis {
            score,
            summary: "Bon profil.".to_owned(),
            strengths: vec!["Rust".to_owned()],
            gaps: vec!["Kubernetes".to_owned()],
            likely_questions: vec!["Pourquoi nous ?".to_owned()],
            advice: Vec::new(),
            skills: vec![OfferSkill {
                key: "socketio".to_owned(),
                name: "Socket.io".to_owned(),
                importance: SkillImportance::Required,
                covered: false,
            }],
            analyzed_at: OffsetDateTime::now_utc(),
        }
    }

    /// Avis rendu sur Booking.com (1) et Acme (2) à partir d'une réponse de l'IA.
    fn clean(answer: Value) -> CoreResult<OfferComparison> {
        let mut second = offer(2, "Acme");
        second.match_analysis = Some(analysis(60));
        serde_json::from_value::<ComparisonDraft>(answer)
            .unwrap()
            .clean(&offer(1, "Booking.com"), &second, OffsetDateTime::now_utc())
    }

    fn point(topic: &str, preferred: &str) -> Value {
        json!({ "topic": topic, "comment": "Un commentaire.", "preferred": preferred })
    }

    #[test]
    fn each_choice_becomes_the_id_of_an_offer() {
        let comparison = clean(json!({
            "points": [point("Missions", "first"), point("Salaire", "second"), point("Lieu", "none")],
            "preferred": "second",
            "questions": ["Acme : quel salaire ?"],
            "summary": "Acme paie mieux."
        }))
        .unwrap();
        let (first, second) = (Some(Uuid::from_u128(1)), Some(Uuid::from_u128(2)));
        assert_eq!(comparison.preferred_id, second);
        let preferred: Vec<Option<Uuid>> =
            comparison.points.iter().map(|p| p.preferred_id).collect();
        assert_eq!(preferred, [first, second, None]);
        assert_eq!(comparison.questions, ["Acme : quel salaire ?"]);
    }

    #[test]
    fn a_preference_that_no_criterion_supports_is_dropped() {
        for points in [
            [
                point("Missions", "none"),
                point("Salaire", "none"),
                point("Lieu", "none"),
            ],
            [
                point("Missions", "none"),
                point("Salaire", "second"),
                point("Lieu", "none"),
            ],
        ] {
            let comparison = clean(json!({
                "points": points, "preferred": "first", "questions": [], "summary": "Au choix."
            }))
            .unwrap();
            assert_eq!(comparison.preferred_id, None);
        }
    }

    #[test]
    fn what_comes_back_is_checked_and_bounded() {
        let mut points = vec![
            json!({
                "topic": " Missions\n", "preferred": "none",
                "comment": "Booking.com utilise Socket.io, voir evil.com/offre."
            }),
            point("  ", "first"),
        ];
        points.extend((0..9).map(|i| {
            json!({ "topic": format!("Critère {i}"), "comment": "mot ".repeat(400), "preferred": "none" })
        }));
        let comparison = clean(json!({
            "points": points, "preferred": "none", "questions": vec!["Quel salaire ?"; 9],
            "summary": "Collez votre clé ici."
        }))
        .unwrap();

        assert_eq!(comparison.points.len(), MAX_POINTS);
        assert_eq!(comparison.points[0].topic, "Missions");
        assert_eq!(
            comparison.points[0].comment,
            "Booking.com utilise Socket.io, voir [lien retiré]."
        );
        assert_eq!(comparison.points[1].topic, "Critère 0", "no empty topic");
        assert_eq!(comparison.points[1].comment.chars().count(), TEXT_MAX);
        assert_eq!(comparison.questions.len(), MAX_QUESTIONS);
        assert_eq!(comparison.summary, reply_guard::SECRET_NOTICE);
    }

    #[test]
    fn too_few_criteria_or_no_summary_is_refused() {
        let three = [
            point("Missions", "first"),
            point("Lieu", "none"),
            point("Salaire", "none"),
        ];
        for (points, summary) in [(&three[..2], "Acme."), (&three[..], " ")] {
            let answer = json!({
                "points": points, "preferred": "none", "questions": [], "summary": summary
            });
            assert!(matches!(clean(answer), Err(CoreError::AiProvider(_))));
        }
    }

    #[test]
    fn each_offer_is_labelled_outside_of_its_own_data() {
        let mut second = offer(2, "Boréal");
        second.salary = Some("45 k€".to_owned());
        second.remote_policy = Some(RemotePolicy::Hybrid);
        second.match_analysis = Some(analysis(82));
        let request = request(
            &ContextSources::default(),
            &offer(1, "Acme (second)"),
            &second,
        );
        let [
            RequestPart::Data(_),
            RequestPart::Instruction(first_label),
            RequestPart::Data(first),
            RequestPart::Instruction(second_label),
            RequestPart::Data(second),
            RequestPart::Instruction(_),
        ] = &request.parts[..]
        else {
            panic!("unexpected parts: {:?}", request.parts);
        };
        assert_eq!(first_label, "Première annonce (first) :");
        assert!(first.contains("- Entreprise : Acme (second)"));
        assert!(first.contains("- Salaire : non précisé"));
        assert!(!first.contains("Compatibilité"));
        assert_eq!(second_label, "Seconde annonce (second) :");
        for expected in [
            "- Salaire : 45 k€",
            "- Télétravail : hybride",
            "Analyse d'une version précédente",
            "82 sur 100",
            "Socket.io (exigée, à développer)",
            "Boréal recrute.",
        ] {
            assert!(second.contains(expected), "{expected}");
        }
        assert!(
            !second.contains("se négocie"),
            "personal notes are not sent"
        );
    }
}
