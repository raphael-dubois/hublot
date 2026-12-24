//! Actions IA complètes, de la requête à l'enregistrement en base.
//!
//! Ordre suivi par chaque action :
//! 1. lire et vérifier les données (404, 403 note privée…) **avant** d'appeler
//!    Google : une requête invalide n'entame pas les limites gratuites de la
//!    clé de la personne ;
//! 2. construire le contexte de personnalisation ;
//! 3. `acquire` : choisir le fournisseur (clé de la personne ou mode démo) ;
//! 4. appeler le fournisseur, puis `settle` (conversion de l'erreur) ;
//! 5. nettoyer la réponse de l'IA et l'enregistrer.

use chrono::{SubsecRound, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::ai::context::{self, ContextSources, wrap_untrusted};
use crate::ai::service::AiService;
use crate::ai::{OfferAnalysisRequest, OfferSkillDraft, StoryDraft, StoryExtractionRequest};
use crate::domain::Language;
use crate::domain::application::{Application, MatchAnalysis, OfferSkill};
use crate::domain::note::Note;
use crate::domain::skill::{SKILL_NAME_MAX, skill_key};
use crate::domain::story::{CareerStory, StoryFields};
use crate::domain::user::User;
use crate::domain::validate::{MEDIUM_TEXT_MAX, SHORT_TEXT_MAX};
use crate::error::{CoreError, CoreResult};
use crate::messages::field as msg;
use crate::repo;

/// Nombre maximal d'histoires STAR extraites d'une note (contrat : 0 à 3).
pub const MAX_EXTRACTED_STORIES: usize = 3;
/// Nombre maximal d'éléments conservés dans chaque liste d'une analyse.
const MAX_LIST_ITEMS: usize = 8;
/// Nombre maximal de compétences retenues dans une annonce.
const MAX_OFFER_SKILLS: usize = 15;
/// Nombre maximal de noms de compétences donnés à l'IA pour qu'elle les reprenne.
const MAX_KNOWN_SKILLS: usize = 80;

/// `POST /api/applications/{id}/analyze` : analyse l'offre par rapport au
/// profil et enregistre `match_analysis` sur la candidature.
pub async fn analyze_application(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    application_id: Uuid,
) -> CoreResult<Application> {
    let application = repo::applications::get(pool, user.id, application_id).await?;
    let has_offer = application
        .offer_text
        .as_deref()
        .is_some_and(|text| !text.trim().is_empty());
    if !has_offer && application.job_title.trim().is_empty() {
        return Err(CoreError::field("offer_text", msg::OFFER_OR_TITLE_REQUIRED));
    }

    let sources =
        context::load_sources(pool, user.id, &user.display_name, Some(application_id)).await?;
    let language = output_language(&sources);
    let context = sources.render_untrusted(language);
    let skills = sources
        .profile
        .as_ref()
        .map(|p| p.skills.clone())
        .unwrap_or_default();
    // Sans celles que seule une réalisation cite : sa note est peut-être privée.
    // Les réalisations que l'IA peut lire sont déjà dans le contexte.
    let known_skills: Vec<String> = repo::skills::overview(pool, user.id)
        .await?
        .items
        .into_iter()
        .filter(|skill| skill.in_profile || skill.tracked || skill.offers.total > 0)
        .take(MAX_KNOWN_SKILLS)
        .map(|skill| skill.name)
        .collect();

    let handle = ai.acquire(pool, user.id).await?;
    let request = OfferAnalysisRequest {
        language,
        context: &context,
        company: &application.company,
        job_title: &application.job_title,
        offer_text: application.offer_text.as_deref(),
        profile_skills: &skills,
        known_skills: &known_skills,
    };
    let result = handle.provider.analyze_offer(&request).await;
    let draft = handle.settle(result)?;

    let analysis = MatchAnalysis {
        score: draft.score.clamp(0, 100),
        summary: draft.summary.trim().to_owned(),
        strengths: clean_list(draft.strengths),
        gaps: clean_list(draft.gaps),
        likely_questions: clean_list(draft.likely_questions),
        advice: clean_list(draft.advice),
        skills: clean_offer_skills(draft.skills, &skills),
        analyzed_at: Utc::now().trunc_subsecs(0),
    };
    repo::applications::set_match_analysis(
        pool,
        user.id,
        application_id,
        application.offer_text.as_deref(),
        &analysis,
    )
    .await
}

/// `POST /api/notes/{id}/extract-stories` : transforme une note en 0 à 3
/// histoires STAR. **Une note privée est refusée (`403 NOTE_PRIVATE`) avant
/// tout appel à l'IA.**
pub async fn extract_note_stories(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    note_id: Uuid,
) -> CoreResult<Vec<CareerStory>> {
    let note = repo::notes::get(pool, user.id, note_id).await?;
    if note.is_private {
        return Err(CoreError::NotePrivate);
    }
    repo::storage::ensure_room(pool, user.id).await?;

    let sources = ContextSources {
        display_name: user.display_name.clone(),
        profile: repo::profiles::get(pool, user.id).await.ok(),
        ..ContextSources::default()
    };
    let language = output_language(&sources);
    let context = wrap_untrusted(&format!(
        "{}\n{}",
        sources.render(language),
        render_note(&note, language)
    ));

    let handle = ai.acquire(pool, user.id).await?;
    let request = StoryExtractionRequest {
        language,
        context: &context,
        note_title: &note.title,
        note_content: &note.content,
        note_tags: &note.tags,
    };
    let result = handle.provider.extract_stories(&request).await;
    let drafts = handle.settle(result)?;

    let mut tx = pool.begin().await?;
    let mut stories = Vec::new();
    for fields in drafts
        .into_iter()
        .filter_map(|draft| clean_story(draft, note.id))
        .take(MAX_EXTRACTED_STORIES)
    {
        stories.push(repo::stories::create(&mut *tx, user.id, &fields).await?);
    }
    repo::notes::mark_stories_extracted(&mut *tx, user.id, note.id).await?;
    tx.commit().await?;
    Ok(stories)
}

/// Langue des réponses IA : celle choisie dans le profil pour les entretiens.
fn output_language(sources: &ContextSources) -> Language {
    sources
        .profile
        .as_ref()
        .map_or(Language::Fr, |p| p.interview_language)
}

fn render_note(note: &Note, language: Language) -> String {
    let (heading, tags) = match language {
        Language::Fr => ("Note du journal de bord", "Tags"),
        Language::En => ("Work journal note", "Tags"),
    };
    format!(
        "## {heading}\n- Titre : {}\n- {tags} : {}\n\n{}",
        note.title,
        note.tags.join(", "),
        note.content
    )
}

/// Nettoie une liste produite par l'IA : éléments vides retirés, taille bornée.
fn clean_list(items: Vec<String>) -> Vec<String> {
    items
        .into_iter()
        .map(|item| item.trim().to_owned())
        .filter(|item| !item.is_empty())
        .take(MAX_LIST_ITEMS)
        .collect()
}

/// Compétences d'une annonce : noms bornés, une seule fois chacune. Le profil a
/// le dernier mot : une compétence qui y figure est couverte.
fn clean_offer_skills(drafts: Vec<OfferSkillDraft>, profile: &[String]) -> Vec<OfferSkill> {
    let owned: Vec<String> = profile.iter().map(|name| skill_key(name)).collect();
    let mut skills: Vec<OfferSkill> = Vec::new();
    for draft in drafts {
        let name: String = draft.name.trim().chars().take(SKILL_NAME_MAX).collect();
        let key = skill_key(&name);
        if name.is_empty() || skills.iter().any(|skill| skill.key == key) {
            continue;
        }
        skills.push(OfferSkill {
            covered: draft.covered || owned.contains(&key),
            importance: draft.importance,
            key,
            name,
        });
    }
    skills.truncate(MAX_OFFER_SKILLS);
    skills
}

/// Valide une histoire proposée par l'IA ; `None` si une partie STAR manque.
fn clean_story(draft: StoryDraft, note_id: Uuid) -> Option<StoryFields> {
    let text = |value: String, max: usize| -> Option<String> {
        let value: String = value.trim().chars().take(max).collect();
        (!value.is_empty()).then_some(value)
    };
    let mut skills: Vec<String> = Vec::new();
    for skill in draft.skills {
        let skill: String = skill.trim().chars().take(80).collect();
        if !skill.is_empty() && !skills.iter().any(|s| s.eq_ignore_ascii_case(&skill)) {
            skills.push(skill);
        }
    }
    skills.truncate(20);
    Some(StoryFields {
        title: text(draft.title, SHORT_TEXT_MAX)?,
        situation: text(draft.situation, MEDIUM_TEXT_MAX)?,
        task: text(draft.task, MEDIUM_TEXT_MAX)?,
        action: text(draft.action, MEDIUM_TEXT_MAX)?,
        result: text(draft.result, MEDIUM_TEXT_MAX)?,
        skills,
        source_note_id: Some(note_id),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::SkillImportance;

    #[test]
    fn incomplete_ai_stories_are_dropped() {
        let draft = StoryDraft {
            title: "Titre".into(),
            situation: "  ".into(),
            task: "t".into(),
            action: "a".into(),
            result: "r".into(),
            skills: vec![],
        };
        assert!(clean_story(draft, Uuid::new_v4()).is_none());
    }

    #[test]
    fn offer_skills_are_named_once_and_checked_against_the_profile() {
        let draft = |name: &str, covered: bool| OfferSkillDraft {
            name: name.to_owned(),
            importance: SkillImportance::Required,
            covered,
        };
        let skills = clean_offer_skills(
            vec![
                draft(" Kubernetes ", false),
                draft("K8s", true),
                draft("  ", false),
                draft("PostgreSQL", false),
            ],
            &["Postgres".to_owned()],
        );
        let seen: Vec<(&str, bool)> = skills
            .iter()
            .map(|skill| (skill.key.as_str(), skill.covered))
            .collect();
        assert_eq!(seen, [("kubernetes", false), ("postgresql", true)]);

        let many = (0..40)
            .map(|i| draft(&format!("Outil {i}"), false))
            .collect();
        assert_eq!(clean_offer_skills(many, &[]).len(), MAX_OFFER_SKILLS);
    }

    #[test]
    fn ai_lists_are_trimmed_and_bounded() {
        let items = (0..20)
            .map(|i| format!(" point {i} "))
            .chain([String::new()])
            .collect();
        let cleaned = clean_list(items);
        assert_eq!(cleaned.len(), MAX_LIST_ITEMS);
        assert_eq!(cleaned[0], "point 0");
    }
}
