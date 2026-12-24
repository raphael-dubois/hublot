//! Mode démo : des messages bâtis avec les vraies données de la personne, sans
//! IA, donc toujours les mêmes. Ils suivent la langue de l'annonce, français ou
//! anglais.

use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

use super::{Brief, without_brackets};
use crate::ai::context::{ContextSources, excerpt};
use crate::domain::MessageKind;

/// Longueur gardée de chaque partie d'une réalisation (caractères).
const PART_CHARS: usize = 240;

/// Réponse simulée, au même format que celle de l'IA.
pub(super) fn write(brief: &Brief) -> Value {
    let offer = brief.application.offer_text.as_deref().unwrap_or_default();
    let french = !reads_english(offer);
    let t = |fr: String, en: String| if french { fr } else { en };
    let (company, job) = (&brief.application.company, &brief.application.job_title);
    let elided = job.starts_with(['A', 'E', 'I', 'O', 'U', 'É', 'a', 'e', 'i', 'o', 'u', 'é']);
    let of_job = if elided {
        format!("d'{job}")
    } else {
        format!("de {job}")
    };

    // Refaire un message le raccourcit d'un exemple : le mode démo ne comprend
    // pas la demande, mais la nouvelle version n'est pas la même.
    let again = usize::from(brief.previous.is_some() || brief.order.instructions.is_some());
    let detailed = brief.order.kind == MessageKind::CoverLetter;
    let wanted = if detailed { 2 } else { 1 } - again;
    let intro = t(
        "Un exemple de ce que je peux apporter.".to_owned(),
        "One example of what I can bring.".to_owned(),
    );
    let examples = examples(&brief.sources, detailed)
        .into_iter()
        .take(wanted)
        .map(|example| match detailed {
            true => example,
            false => format!("{intro} {example}"),
        });

    let (subject, opening, closing) = match brief.order.kind {
        MessageKind::CoverLetter => (
            t(
                format!("Candidature au poste {of_job}"),
                format!("Application for the {job} position"),
            ),
            match asked_skills(&brief.sources, offer).as_slice() {
                [] => t(
                    format!("Le poste {of_job} chez {company} prolonge ce que je fais déjà."),
                    format!("The {job} role at {company} extends what I already do."),
                ),
                skills => t(
                    format!(
                        "Votre annonce pour le poste {of_job} demande {}. Je m'en sers déjà.",
                        list(skills, "et")
                    ),
                    format!(
                        "Your {job} role calls for {}. I already use them.",
                        list(skills, "and")
                    ),
                ),
            },
            t(
                "J'aimerais comprendre vos priorités pour les premiers mois sur ce poste, et vous \
                 raconter ce travail plus en détail. Êtes-vous disponible pour un échange ?"
                    .to_owned(),
                "I would like to understand your priorities for the first months, and to tell you \
                 more about this work. Would you be available for a call?"
                    .to_owned(),
            ),
        ),
        MessageKind::FollowUp => (
            t(
                format!("Ma candidature au poste {of_job}"),
                format!("My application for the {job} position"),
            ),
            match brief.application.applied_at {
                Some(date) => t(
                    format!(
                        "Je vous ai envoyé ma candidature au poste {of_job} le {}. Ce poste \
                         m'intéresse toujours.",
                        day(date, true)
                    ),
                    format!(
                        "I applied for the {job} position on {}. I am still interested.",
                        day(date, false)
                    ),
                ),
                None => t(
                    format!(
                        "Je vous ai envoyé ma candidature au poste {of_job}, qui m'intéresse \
                         toujours."
                    ),
                    format!("I applied for the {job} position and I am still interested."),
                ),
            },
            t(
                "Je suis disponible pour en parler quand cela vous arrange. Où en est votre \
                 recrutement ?"
                    .to_owned(),
                "I am available to talk whenever it suits you. Where are you in the process?"
                    .to_owned(),
            ),
        ),
        MessageKind::ThankYou => {
            let interview = brief.sources.past_interviews.last();
            let thanks = match interview {
                Some(interview) => t(
                    format!(
                        "Merci pour notre échange du {} au sujet du poste {of_job}.",
                        day(interview.date, true)
                    ),
                    format!(
                        "Thank you for our conversation on {} about the {job} position.",
                        day(interview.date, false)
                    ),
                ),
                None => t(
                    format!("Merci pour notre échange au sujet du poste {of_job}."),
                    format!("Thank you for our conversation about the {job} position."),
                ),
            };
            let question = interview
                .and_then(|interview| interview.questions_asked.as_deref())
                .and_then(first_question);
            let opening = match question {
                Some(question) => t(
                    format!("{thanks} J'ai repensé à votre question : « {question} »"),
                    format!("{thanks} I kept thinking about your question: “{question}”"),
                ),
                None => thanks,
            };
            (
                t(
                    format!("Merci pour notre échange, {job}"),
                    format!("Thank you for our conversation, {job}"),
                ),
                opening,
                t(
                    format!(
                        "Cet échange a confirmé mon envie de rejoindre {company}. Je reste \
                         disponible pour la suite."
                    ),
                    format!(
                        "It confirmed my wish to join {company}. I remain available for the next \
                         steps."
                    ),
                ),
            )
        }
    };

    let mut paragraphs = vec![t("Bonjour,".to_owned(), "Hello,".to_owned()), opening];
    paragraphs.extend(examples);
    paragraphs.push(closing);
    paragraphs.push(t(
        format!("Cordialement,\n{}", brief.sources.display_name),
        format!("Kind regards,\n{}", brief.sources.display_name),
    ));
    json!({
        "subject": without_brackets(&subject),
        "body": without_brackets(&paragraphs.join("\n\n"))
    })
}

/// Exemples à citer : les réalisations les plus proches de l'annonce, sinon les
/// expériences du profil.
fn examples(sources: &ContextSources, detailed: bool) -> Vec<String> {
    let stories = sources.relevant_stories();
    if !stories.is_empty() {
        return stories
            .into_iter()
            .map(|story| {
                if detailed {
                    sentences(&[&story.situation, &story.task, &story.action, &story.result])
                } else {
                    sentences(&[&story.situation, &story.result])
                }
            })
            .collect();
    }
    sources
        .profile
        .iter()
        .flat_map(|profile| &profile.experiences)
        .filter_map(|experience| {
            let title = experience.title.as_deref()?;
            let place = match experience.company.as_deref() {
                Some(company) => format!("{title}, {company}"),
                None => title.to_owned(),
            };
            Some(sentences(&[&place, experience.description.as_deref()?]))
        })
        .collect()
}

/// Met bout à bout des textes courts, chacun fini par un point.
fn sentences(parts: &[&str]) -> String {
    let finished: Vec<String> = parts
        .iter()
        .map(|part| excerpt(part.trim(), PART_CHARS))
        .map(|part| match part.chars().last() {
            Some('.' | '!' | '?' | '…') => part,
            _ => format!("{part}."),
        })
        .collect();
    finished.join(" ")
}

/// Compétences du profil que l'annonce cite, trois au plus.
fn asked_skills<'a>(sources: &'a ContextSources, offer: &str) -> Vec<&'a str> {
    let offer = offer.to_lowercase();
    sources
        .profile
        .iter()
        .flat_map(|profile| &profile.skills)
        .map(String::as_str)
        .filter(|skill| offer.contains(&skill.to_lowercase()))
        .take(3)
        .collect()
}

/// « Rust, Docker et Git ».
fn list(items: &[&str], and: &str) -> String {
    match items {
        [] => String::new(),
        [only] => (*only).to_owned(),
        [first @ .., last] => format!("{} {and} {last}", first.join(", ")),
    }
}

/// La première question d'un texte libre, si elle tient en une ligne.
fn first_question(text: &str) -> Option<&str> {
    let end = text.find('?')?;
    let start = text[..end].rfind(['.', '!', '\n']).map_or(0, |at| at + 1);
    let question = text[start..=end].trim();
    (question.chars().count() <= 160).then_some(question)
}

/// Vrai si l'annonce contient plus de petits mots anglais que français.
fn reads_english(offer: &str) -> bool {
    let words = offer.to_lowercase();
    let count = |known: &[&str]| {
        words
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| known.contains(word))
            .count()
    };
    count(&["the", "and", "you", "with", "for", "our", "we"])
        > count(&[
            "le", "la", "les", "et", "vous", "avec", "pour", "nos", "nous",
        ])
}

/// « 20 décembre » ou « 20 December ».
fn day(date: NaiveDate, french: bool) -> String {
    const FR: [&str; 12] = [
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
    ];
    const EN: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let month = date.month0() as usize;
    match (french, date.day()) {
        (true, 1) => format!("1er {}", FR[month]),
        (true, day) => format!("{day} {}", FR[month]),
        (false, day) => format!("{day} {}", EN[month]),
    }
}
