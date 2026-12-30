//! Les cinq feuilles du fichier, dans l'ordre du contrat (section 4.13).

use std::collections::HashMap;

use rust_xlsxwriter::XlsxError;

use super::labels;
use super::table::{Book, Cell, Tone, bars, column};
use crate::domain::application::ApplicationRow;
use crate::domain::certification::UserCertification;
use crate::domain::skill::{Skill, SkillPlan};
use crate::domain::story::CareerStory;
use crate::domain::{ApplicationStatus, CertificationStatus, SkillStatus};
use crate::repo::certifications::is_to_learn;

/// Entreprises citées pour une compétence : au-delà, on ne lit plus la liste.
const MAX_COMPANIES: usize = 10;

/// Ce que la personne sait faire d'abord, puis ce qu'elle apprend. Une
/// compétence qu'elle a écartée n'a rien à faire dans ce fichier.
pub fn skills(book: &mut Book, skills: &[Skill]) -> Result<(), XlsxError> {
    use SkillStatus::{Acquired, Learning, ToLearn};
    let having = |status| skills.iter().filter(move |skill| skill.status == status);
    let summary = counted(
        "Aucune compétence pour le moment.",
        [
            (having(Acquired).count(), "acquise", "acquises"),
            (having(Learning).count(), "en cours", "en cours"),
            (having(ToLearn).count(), "à développer", "à développer"),
        ],
    );
    let rows = [Acquired, Learning, ToLearn].into_iter().flat_map(having);
    book.add_sheet(
        "Compétences",
        &summary,
        &[
            column("Compétence", 34.0),
            column("Statut", 16.0),
            column("Au profil", 14.0),
            column("Annonces qui la demandent", 17.0),
            column("Dont exigée", 15.0),
            column("Réalisations qui la prouvent", 19.0),
            column("Dernière note d'entraînement, sur 100", 24.0),
        ],
        rows.map(|skill| {
            [
                skill.name.as_str().into(),
                skill_status(skill.status),
                Cell::Label(if skill.in_profile { "Oui" } else { "Non" }, Tone::Plain),
                skill.offers.total.into(),
                skill.offers.required.into(),
                skill.stories.into(),
                skill.practice.as_ref().map(|p| p.last_score).into(),
            ]
        }),
    )
}

/// Les compétences à travailler, les plus demandées d'abord : c'est l'ordre du
/// suivi.
pub fn skills_to_learn(
    book: &mut Book,
    skills: &[Skill],
    companies: &HashMap<String, Vec<String>>,
) -> Result<(), XlsxError> {
    let rows = skills.iter().filter(|skill| is_to_learn(skill));
    let summary = match rows.clone().count() {
        0 => "Aucune compétence à développer pour le moment.".to_owned(),
        1 => "1 compétence.".to_owned(),
        count => format!("{count} compétences, les plus demandées d'abord."),
    };
    book.add_sheet(
        "À développer",
        &summary,
        &[
            column("Compétence", 34.0),
            column("Statut", 16.0),
            bars("Annonces qui la demandent", 18.0),
            column("Dont exigée", 15.0),
            column("Entreprises qui la demandent", 58.0),
            column("Avancement du plan", 24.0),
        ],
        rows.map(|skill| {
            [
                skill.name.as_str().into(),
                skill_status(skill.status),
                skill.offers.total.into(),
                skill.offers.required.into(),
                companies.get(&skill.key).map(|names| listed(names)).into(),
                skill.plan.as_ref().map(plan_progress).into(),
            ]
        }),
    )
}

/// Ce que la personne a fait, au format STAR.
pub fn stories(book: &mut Book, stories: &[CareerStory]) -> Result<(), XlsxError> {
    let summary = counted(
        "Aucune réalisation pour le moment.",
        [(stories.len(), "réalisation", "réalisations")],
    );
    book.add_sheet(
        "Réalisations",
        &summary,
        &[
            column("Réalisation", 28.0),
            column("Situation", 42.0),
            column("Tâche", 36.0),
            column("Action", 48.0),
            column("Résultat", 42.0),
            column("Compétences", 26.0),
        ],
        stories.iter().map(|story| {
            [
                story.title.as_str().into(),
                story.situation.as_str().into(),
                story.task.as_str().into(),
                story.action.as_str().into(),
                story.result.as_str().into(),
                story.skills.join(", ").into(),
            ]
        }),
    )
}

/// Les certifications obtenues, puis prévues, puis conseillées. Celles que la
/// personne a écartées n'y sont pas.
pub fn certifications(
    book: &mut Book,
    certifications: &[UserCertification],
) -> Result<(), XlsxError> {
    use CertificationStatus::{Passed, Planned, Suggested};
    let having = |status| certifications.iter().filter(move |c| c.status == status);
    let summary = counted(
        "Aucune certification pour le moment.",
        [
            (having(Passed).count(), "obtenue", "obtenues"),
            (having(Planned).count(), "prévue", "prévues"),
            (
                having(Suggested).count(),
                "conseillée par Hublot AI",
                "conseillées par Hublot AI",
            ),
        ],
    );
    let rows = [Passed, Planned, Suggested].into_iter().flat_map(having);
    book.add_sheet(
        "Certifications",
        &summary,
        &[
            column("Certification", 60.0),
            column("Statut", 16.0),
            column("Organisme", 36.0),
            column("Au registre jusqu'au", 14.0),
            column("Page officielle", 28.0),
        ],
        rows.map(|user_certification| {
            let UserCertification {
                certification,
                status,
                ..
            } = user_certification;
            let tone = match status {
                Passed => Tone::Starboard,
                Planned => Tone::Cire,
                Suggested | CertificationStatus::Dismissed => Tone::Plain,
            };
            [
                certification.title.as_str().into(),
                Cell::Label(labels::certification_status(*status), tone),
                certification.issuer.as_deref().into(),
                certification.valid_until.into(),
                Cell::Link(&certification.url),
            ]
        }),
    )
}

/// Toutes les candidatures, les dernières envoyées d'abord : de quoi justifier
/// une recherche d'emploi.
pub fn applications(book: &mut Book, applications: &[ApplicationRow]) -> Result<(), XlsxError> {
    use ApplicationStatus::{Accepted, Applied, Interview, Offer, Rejected, Wishlist};
    let count = |status| {
        let having = applications
            .iter()
            .filter(|row| row.summary.status == status);
        having.count()
    };
    let summary = counted(
        "Aucune candidature pour le moment.",
        [
            (count(Applied), "envoyée", "envoyées"),
            (count(Interview), "en entretien", "en entretien"),
            (count(Offer), "offre reçue", "offres reçues"),
            (count(Accepted), "acceptée", "acceptées"),
            (count(Rejected), "sans suite", "sans suite"),
            (count(Wishlist), "à postuler", "à postuler"),
        ],
    );
    book.add_sheet(
        "Candidatures",
        &summary,
        &[
            column("Entreprise", 30.0),
            column("Poste", 36.0),
            column("Statut", 16.0),
            column("Contrat", 14.0),
            column("Lieu", 20.0),
            column("Télétravail", 20.0),
            column("Salaire", 20.0),
            column("Source", 23.0),
            column("Envoyée le", 15.0),
            // Une espace insécable coupe le titre au bon endroit.
            column("Relance prévue\u{a0}le", 14.0),
            column("Compatibilité sur\u{a0}100", 17.0),
            column("Annonce", 27.0),
        ],
        applications.iter().map(|row| {
            let application = &row.summary;
            let tone = match application.status {
                Wishlist => Tone::Plain,
                Applied => Tone::Sky,
                Interview => Tone::Cire,
                Offer | Accepted => Tone::Starboard,
                Rejected => Tone::Port,
            };
            [
                application.company.as_str().into(),
                application.job_title.as_str().into(),
                Cell::Label(labels::application_status(application.status), tone),
                application.contract_type.map(labels::contract_type).into(),
                application.location.as_deref().into(),
                application.remote_policy.map(labels::remote_policy).into(),
                application.salary.as_deref().into(),
                application.source.map(labels::application_source).into(),
                application.applied_at.into(),
                application.follow_up_at.into(),
                application.score.into(),
                row.offer_url.as_deref().map_or(Cell::Empty, Cell::Link),
            ]
        }),
    )
}

fn skill_status(status: SkillStatus) -> Cell<'static> {
    let tone = match status {
        SkillStatus::Acquired => Tone::Starboard,
        SkillStatus::Learning => Tone::Cire,
        SkillStatus::ToLearn | SkillStatus::Ignored => Tone::Plain,
    };
    Cell::Label(labels::skill_status(status), tone)
}

/// « 12 acquises, 1 en cours. » : un groupe vide n'est pas cité, et `nothing`
/// remplace la phrase s'ils le sont tous.
fn counted<const GROUPS: usize>(nothing: &str, groups: [(usize, &str, &str); GROUPS]) -> String {
    let parts: Vec<String> = groups
        .into_iter()
        .filter(|(count, ..)| *count > 0)
        .map(|(count, one, many)| format!("{count} {}", if count == 1 { one } else { many }))
        .collect();
    if parts.is_empty() {
        return nothing.to_owned();
    }
    format!("{}.", parts.join(", "))
}

/// « Acme, Boréal, Marée », ou « Acme, Boréal… et 4 autres » quand il y en a trop.
fn listed(names: &[String]) -> String {
    let (shown, others) = names.split_at(names.len().min(MAX_COMPANIES));
    let shown = shown.join(", ");
    match others.len() {
        0 => shown,
        1 => format!("{shown} et une autre"),
        count => format!("{shown} et {count} autres"),
    }
}

/// « 2 étapes sur 5 », comme dans la page Compétences.
fn plan_progress(plan: &SkillPlan) -> Cell<'static> {
    let done = plan.steps.iter().filter(|step| step.done).count();
    let steps = if done > 1 { "étapes" } else { "étape" };
    format!("{done} {steps} sur {}", plan.steps.len()).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summaries_agree_in_number_and_skip_empty_groups() {
        let groups = |passed, planned| {
            [
                (passed, "obtenue", "obtenues"),
                (planned, "prévue", "prévues"),
            ]
        };
        assert_eq!(counted("Rien.", groups(1, 2)), "1 obtenue, 2 prévues.");
        assert_eq!(counted("Rien.", groups(0, 1)), "1 prévue.");
        assert_eq!(counted("Rien.", groups(0, 0)), "Rien.");
    }

    #[test]
    fn long_lists_of_companies_are_cut() {
        let companies = |count: usize| {
            let names: Vec<String> = (1..=count).map(|n| format!("E{n}")).collect();
            listed(&names)
        };
        assert_eq!(companies(2), "E1, E2");
        assert!(companies(10).ends_with("E9, E10"));
        assert!(companies(11).ends_with("E10 et une autre"));
        assert!(companies(14).ends_with("E10 et 4 autres"));
    }
}
