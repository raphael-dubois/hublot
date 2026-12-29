//! Priorités du jour (`GET /api/priorities`) : trois actions au plus, la plus
//! utile d'abord, choisies par des règles fixes, sans IA.
//!
//! Chaque action a une raison d'apparaître et une façon de disparaître : elle
//! est faite, ou elle n'est plus d'actualité. La personne ne revoit donc pas la
//! même tous les jours sans raison.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime, SignedDuration};
use uuid::Uuid;

use crate::domain::enums::{
    ApplicationStatus, PriorityKind, RealInterviewKind, Situation, SkillStatus,
};
use crate::domain::skill::Skill;

/// Au-delà, ce ne sont plus des priorités.
const MAX_PRIORITIES: usize = 3;
/// Un entretien se prépare dans la semaine qui le précède.
const PREP_DAYS: i64 = 7;
/// Un remerciement s'envoie dans les trois jours qui suivent l'entretien.
pub const THANKS_DAYS: i64 = 3;
/// Trois jours avant de rappeler une candidature à envoyer ou une compétence en
/// cours : la personne s'en occupe peut-être déjà.
const REMINDER_DAYS: i64 = 3;
/// Après un mois, une relance ou une annonce n'est plus d'actualité.
const STALE_DAYS: i64 = 30;
/// Une relance écrite un peu en avance compte pour la date prévue, comme dans la
/// section « Messages » d'une candidature.
const EARLY_DAYS: i64 = 2;
/// Compatibilité à partir de laquelle une candidature mérite d'être envoyée.
const HIGH_SCORE: i32 = 70;
/// Une seule annonce ne suffit pas pour conseiller une compétence.
const MIN_OFFERS: usize = 2;
/// Les jours se comptent depuis la veille de l'an 1, ici en jours juliens. Un
/// autre départ décalerait la candidature du jour.
const DAY_ZERO: i32 = 1_721_425;

/// Action utile du jour (`Priority` du contrat).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Priority {
    pub kind: PriorityKind,
    pub application: Option<PriorityApplication>,
    pub real_interview: Option<PriorityInterview>,
    pub skill: Option<PrioritySkill>,
    /// Relance prévue, ou jour de l'entretien.
    pub date: Option<Date>,
    /// Nombre d'offres d'emploi arrivées depuis la dernière visite.
    pub new_offers: Option<i64>,
}

impl Priority {
    /// Une action sans objet : chaque règle ajoute ce qui la concerne.
    fn new(kind: PriorityKind) -> Self {
        Self {
            kind,
            application: None,
            real_interview: None,
            skill: None,
            date: None,
            new_offers: None,
        }
    }
}

/// Réponse de `GET /api/priorities`.
#[derive(Debug, Clone, Serialize)]
pub struct Priorities {
    pub items: Vec<Priority>,
}

/// Candidature concernée par une action.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, sqlx::FromRow)]
pub struct PriorityApplication {
    pub id: Uuid,
    pub company: String,
    pub job_title: String,
}

/// Entretien réel concerné par une action.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
pub struct PriorityInterview {
    pub id: Uuid,
    pub company: String,
    pub kind: RealInterviewKind,
    pub round_number: i32,
}

/// Compétence concernée par une action.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PrioritySkill {
    pub key: String,
    pub name: String,
    pub status: SkillStatus,
    /// Nombre d'annonces qui la demandent.
    pub offers: usize,
}

/// Ce qui sert à choisir, lu en base par `repo::priorities`.
#[derive(Debug, Clone)]
pub struct PrioritySources {
    /// Entretiens qui attendent leur réponse, dans l'ordre des dates.
    pub interviews: Vec<InterviewFacts>,
    pub applications: Vec<ApplicationFacts>,
    /// Suivi des compétences, les plus demandées d'abord.
    pub skills: Vec<Skill>,
    pub situation: Situation,
    pub has_profile_skills: bool,
    /// Offres trouvées que la personne n'a pas encore vues.
    pub new_offers: i64,
}

/// Entretien réel, et ce qui a déjà été fait pour lui.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct InterviewFacts {
    #[sqlx(flatten)]
    pub interview: PriorityInterview,
    #[sqlx(json(nullable))]
    pub application: Option<PriorityApplication>,
    pub date: Date,
    /// Vrai si une simulation a été terminée depuis que l'entretien est déclaré.
    pub practiced: bool,
    /// Dernier remerciement rédigé pour la même candidature.
    pub thanked_at: Option<OffsetDateTime>,
}

/// Candidature à relancer ou à envoyer.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ApplicationFacts {
    #[sqlx(flatten)]
    pub application: PriorityApplication,
    pub status: ApplicationStatus,
    pub follow_up_at: Option<Date>,
    /// Dernière relance rédigée.
    pub followed_up_at: Option<OffsetDateTime>,
    pub score: Option<i32>,
    pub created_at: OffsetDateTime,
}

/// Choisit les actions du jour, la plus utile d'abord : ce qui a une date
/// (entretien, remerciement, relance), puis ce qui prépare la suite.
pub fn choose(sources: &PrioritySources, today: Date) -> Vec<Priority> {
    let mut chosen = interviews_to_prepare(sources, today);
    chosen.extend(thank_yous(sources, today));
    let next_steps: Vec<Priority> = [
        profile_to_complete(sources),
        application_to_send(sources, today),
        offers_to_read(sources),
        skill_to_work_on(sources, today),
    ]
    .into_iter()
    .flatten()
    .collect();
    // Les relances s'accumulent vite et ne doivent pas cacher le reste : la plus
    // en retard a sa place, les autres prennent celles qui restent libres.
    let free = MAX_PRIORITIES.saturating_sub(chosen.len() + next_steps.len());
    chosen.extend(follow_ups(sources, today).into_iter().take(free.max(1)));
    chosen.extend(next_steps);
    chosen.truncate(MAX_PRIORITIES);
    chosen
}

/// Entretiens de la semaine, sans simulation depuis qu'ils sont déclarés. Une
/// simulation prépare tous les tours d'une candidature : seul le plus proche
/// compte.
fn interviews_to_prepare(sources: &PrioritySources, today: Date) -> Vec<Priority> {
    let mut seen = HashSet::new();
    sources
        .interviews
        .iter()
        .filter(|facts| (0..=PREP_DAYS).contains(&(facts.date - today).whole_days()))
        .filter(|facts| !facts.practiced)
        .filter(|facts| facts.application.as_ref().is_none_or(|a| seen.insert(a.id)))
        .map(|facts| Priority {
            application: facts.application.clone(),
            real_interview: Some(facts.interview.clone()),
            date: Some(facts.date),
            ..Priority::new(PriorityKind::InterviewPrep)
        })
        .collect()
}

/// Vrai si ce message est écrit depuis ce jour : l'action est faite.
fn written_since(message: Option<OffsetDateTime>, day: Date) -> bool {
    message.is_some_and(|at| at.date() >= day)
}

/// Entretiens passés depuis un à trois jours, sans remerciement rédigé. Sans
/// candidature liée, il n'y a pas de fiche où l'écrire : rien n'est proposé.
fn thank_yous(sources: &PrioritySources, today: Date) -> Vec<Priority> {
    sources
        .interviews
        .iter()
        .filter(|facts| (1..=THANKS_DAYS).contains(&(today - facts.date).whole_days()))
        .filter(|facts| facts.application.is_some())
        .filter(|facts| !written_since(facts.thanked_at, facts.date))
        .map(|facts| Priority {
            application: facts.application.clone(),
            real_interview: Some(facts.interview.clone()),
            date: Some(facts.date),
            ..Priority::new(PriorityKind::ThankYou)
        })
        .collect()
}

/// Relances dues et pas encore rédigées, la plus en retard d'abord. Un entretien
/// déclaré vaut réponse : il n'y a plus rien à relancer.
fn follow_ups(sources: &PrioritySources, today: Date) -> Vec<Priority> {
    let answered = |id: Uuid| {
        let mut linked = sources.interviews.iter().flat_map(|i| &i.application);
        linked.any(|application| application.id == id)
    };
    let mut late: Vec<(Date, &PriorityApplication)> = sources
        .applications
        .iter()
        .filter(|facts| facts.status == ApplicationStatus::Applied)
        .filter(|facts| !answered(facts.application.id))
        .filter_map(|facts| {
            let date = facts.follow_up_at?;
            let written = written_since(
                facts.followed_up_at,
                date - SignedDuration::days(EARLY_DAYS),
            );
            (!written).then_some((date, &facts.application))
        })
        .filter(|(date, _)| (0..=STALE_DAYS).contains(&(today - *date).whole_days()))
        .collect();
    late.sort_by_key(|(date, _)| *date);
    late.into_iter()
        .map(|(date, application)| Priority {
            application: Some(application.clone()),
            date: Some(date),
            ..Priority::new(PriorityKind::FollowUp)
        })
        .collect()
}

/// Un profil sans compétence prive de sens l'analyse des annonces. Une personne
/// en poste n'en a pas besoin pour tenir son journal.
fn profile_to_complete(sources: &PrioritySources) -> Option<Priority> {
    (!sources.has_profile_skills && sources.situation != Situation::Employed)
        .then(|| Priority::new(PriorityKind::Profile))
}

/// Une candidature très compatible, mise de côté depuis au moins trois jours.
/// S'il y en a plusieurs, chacune a son jour.
fn application_to_send(sources: &PrioritySources, today: Date) -> Option<Priority> {
    let ready: Vec<&PriorityApplication> = sources
        .applications
        .iter()
        .filter(|facts| facts.status == ApplicationStatus::Wishlist)
        .filter(|facts| facts.score.is_some_and(|score| score >= HIGH_SCORE))
        .filter(|facts| {
            let age = (today - facts.created_at.date()).whole_days();
            (REMINDER_DAYS..=STALE_DAYS).contains(&age)
        })
        .map(|facts| &facts.application)
        .collect();
    let turn = (today.to_julian_day() - DAY_ZERO)
        .unsigned_abs()
        .checked_rem(ready.len() as u32)?;
    Some(Priority {
        application: Some(ready[turn as usize].clone()),
        ..Priority::new(PriorityKind::Apply)
    })
}

/// Des offres sont arrivées depuis la dernière visite de la page. L'ouvrir
/// suffit : elles ne sont plus nouvelles.
fn offers_to_read(sources: &PrioritySources) -> Option<Priority> {
    (sources.new_offers > 0).then(|| Priority {
        new_offers: Some(sources.new_offers),
        ..Priority::new(PriorityKind::Offers)
    })
}

/// La compétence que la page Compétences met en tête : une compétence en cours,
/// si elle attend depuis trois jours, sinon la plus demandée des autres.
fn skill_to_work_on(sources: &PrioritySources, today: Date) -> Option<Priority> {
    let having = |status| {
        sources
            .skills
            .iter()
            .filter(move |skill| skill.status == status)
    };
    let skill = if having(SkillStatus::Learning).next().is_some() {
        having(SkillStatus::Learning).find(|skill| {
            // Une étape cochée ou une simulation : la personne vient d'avancer.
            let practiced = skill.practice.as_ref().map(|practice| practice.last_at);
            (skill.updated_at.max(practiced))
                .is_some_and(|at| (today - at.date()).whole_days() >= REMINDER_DAYS)
        })?
    } else if sources.has_profile_skills {
        having(SkillStatus::ToLearn).find(|skill| skill.offers.total >= MIN_OFFERS)?
    } else {
        // Sans compétence au profil, tout paraît manquer : le conseil serait faux.
        return None;
    };
    Some(Priority {
        skill: Some(PrioritySkill {
            key: skill.key.clone(),
            name: skill.name.clone(),
            status: skill.status,
            offers: skill.offers.total,
        }),
        ..Priority::new(PriorityKind::Skill)
    })
}

#[cfg(test)]
mod tests {
    use time::macros::date;

    use super::*;
    use crate::domain::skill::{SkillDemand, SkillPractice};

    fn today() -> Date {
        date!(2026 - 12 - 14)
    }

    /// Date située à `days` jours d'aujourd'hui (négatif : dans le passé).
    fn day(days: i64) -> Date {
        today() + SignedDuration::days(days)
    }

    fn moment(days: i64) -> OffsetDateTime {
        day(days).midnight().assume_utc()
    }

    /// Une personne en recherche, au profil rempli, qui n'a rien à faire.
    fn calm() -> PrioritySources {
        PrioritySources {
            interviews: Vec::new(),
            applications: Vec::new(),
            skills: Vec::new(),
            situation: Situation::JobSeeking,
            has_profile_skills: true,
            new_offers: 0,
        }
    }

    fn application(company: &str) -> PriorityApplication {
        PriorityApplication {
            id: Uuid::new_v4(),
            company: company.to_owned(),
            job_title: "Développeuse".to_owned(),
        }
    }

    fn interview(company: &str, days: i64) -> InterviewFacts {
        InterviewFacts {
            interview: PriorityInterview {
                id: Uuid::new_v4(),
                company: company.to_owned(),
                kind: RealInterviewKind::Hr,
                round_number: 1,
            },
            application: Some(application(company)),
            date: day(days),
            practiced: false,
            thanked_at: None,
        }
    }

    /// Candidature envoyée, dont la relance était prévue à cette date.
    fn sent(company: &str, follow_up: i64) -> ApplicationFacts {
        ApplicationFacts {
            application: application(company),
            status: ApplicationStatus::Applied,
            follow_up_at: Some(day(follow_up)),
            followed_up_at: None,
            score: None,
            created_at: moment(follow_up - 7),
        }
    }

    /// Candidature mise de côté à cette date, avec sa compatibilité.
    fn saved(company: &str, score: i32, created: i64) -> ApplicationFacts {
        ApplicationFacts {
            application: application(company),
            status: ApplicationStatus::Wishlist,
            follow_up_at: None,
            followed_up_at: None,
            score: Some(score),
            created_at: moment(created),
        }
    }

    fn skill(name: &str, status: SkillStatus, offers: usize, updated: Option<i64>) -> Skill {
        Skill {
            key: name.to_lowercase(),
            name: name.to_owned(),
            status,
            tracked: updated.is_some(),
            in_profile: false,
            offers: SkillDemand {
                total: offers,
                required: 0,
            },
            stories: 0,
            practice: None,
            plan: None,
            updated_at: updated.map(moment),
        }
    }

    /// Ce que la personne lirait : le type de l'action, et de quoi elle parle.
    fn read(sources: &PrioritySources) -> Vec<String> {
        read_on(sources, today())
    }

    fn read_on(sources: &PrioritySources, today: Date) -> Vec<String> {
        choose(sources, today)
            .iter()
            .map(|priority| {
                let interview = priority.real_interview.as_ref().map(|i| &i.company);
                let application = priority.application.as_ref().map(|a| &a.company);
                let skill = priority.skill.as_ref().map(|s| &s.name);
                let subject = interview.or(application).or(skill);
                format!("{} {}", priority.kind, subject.map_or("", String::as_str))
            })
            .collect()
    }

    #[test]
    fn nothing_urgent_is_an_empty_list() {
        assert!(choose(&calm(), today()).is_empty());
    }

    #[test]
    fn dated_actions_come_first() {
        let sources = PrioritySources {
            interviews: vec![interview("Hier", -1), interview("Bientôt", 5)],
            applications: vec![saved("Compatible", 90, -4), sent("Relance", -2)],
            skills: vec![skill("Docker", SkillStatus::ToLearn, 4, None)],
            ..calm()
        };
        assert_eq!(
            read(&sources),
            [
                "interview_prep Bientôt",
                "thank_you Hier",
                "follow_up Relance"
            ]
        );
    }

    #[test]
    fn an_interview_is_prepared_during_the_week_before() {
        let within = |days| {
            let interviews = vec![interview("Acme", days)];
            !read(&PrioritySources {
                interviews,
                ..calm()
            })
            .is_empty()
        };
        assert!(within(0) && within(7));
        assert!(!within(8));

        // Deux tours chez la même entreprise se préparent ensemble.
        let (next, mut later) = (interview("Acme", 2), interview("Acme", 6));
        later.application = next.application.clone();
        let interviews = vec![next, later, interview("Boréal", 6)];
        assert_eq!(
            read(&PrioritySources {
                interviews,
                ..calm()
            }),
            ["interview_prep Acme", "interview_prep Boréal"]
        );

        // Une simulation terminée depuis suffit.
        let mut practiced = interview("Acme", 2);
        practiced.practiced = true;
        let interviews = vec![practiced];
        assert!(
            read(&PrioritySources {
                interviews,
                ..calm()
            })
            .is_empty()
        );
    }

    #[test]
    fn a_thank_you_waits_for_the_day_after_and_lasts_three_days() {
        let on = |days| {
            let interviews = vec![InterviewFacts {
                practiced: true,
                ..interview("Acme", days)
            }];
            read(&PrioritySources {
                interviews,
                ..calm()
            })
        };
        assert!(on(0).is_empty());
        assert_eq!(on(-1), ["thank_you Acme"]);
        assert_eq!(on(-3), ["thank_you Acme"]);
        assert!(on(-4).is_empty());

        // Sans candidature liée, il n'y a pas d'endroit où l'écrire.
        let interviews = vec![InterviewFacts {
            application: None,
            ..interview("Acme", -1)
        }];
        assert!(
            read(&PrioritySources {
                interviews,
                ..calm()
            })
            .is_empty()
        );
    }

    #[test]
    fn a_message_already_written_is_not_asked_again() {
        // Le remerciement d'un tour précédent ne compte pas pour celui-ci.
        let thanked = |days| {
            let interviews = vec![InterviewFacts {
                thanked_at: Some(moment(days)),
                ..interview("Acme", -1)
            }];
            read(&PrioritySources {
                interviews,
                ..calm()
            })
            .is_empty()
        };
        assert!(thanked(0) && thanked(-1));
        assert!(!thanked(-2));

        let followed_up = |days| {
            let applications = vec![ApplicationFacts {
                followed_up_at: Some(moment(days)),
                ..sent("Acme", -3)
            }];
            read(&PrioritySources {
                applications,
                ..calm()
            })
            .is_empty()
        };
        assert!(followed_up(-1) && followed_up(-5));
        assert!(!followed_up(-6), "written for an earlier date");
    }

    #[test]
    fn the_most_overdue_follow_up_comes_first_until_it_is_too_late() {
        let applications = vec![
            sent("Trop tard", -31),
            sent("Aujourd'hui", 0),
            sent("En retard", -10),
            sent("Demain", 1),
        ];
        assert_eq!(
            read(&PrioritySources {
                applications,
                ..calm()
            }),
            ["follow_up En retard", "follow_up Aujourd'hui"]
        );
    }

    #[test]
    fn follow_ups_leave_room_for_the_rest() {
        let mut sources = PrioritySources {
            applications: vec![sent("A", -3), sent("B", -2), sent("C", -1), sent("D", 0)],
            ..calm()
        };
        assert_eq!(
            read(&sources),
            ["follow_up A", "follow_up B", "follow_up C"]
        );

        sources.skills = vec![skill("Docker", SkillStatus::ToLearn, 2, None)];
        assert_eq!(
            read(&sources),
            ["follow_up A", "follow_up B", "skill Docker"]
        );

        sources.applications.push(saved("Compatible", 85, -4));
        assert_eq!(
            read(&sources),
            ["follow_up A", "apply Compatible", "skill Docker"]
        );
    }

    #[test]
    fn a_company_that_answered_is_not_chased() {
        let interviews = vec![interview("Acme", 12)];
        let mut chased = sent("Acme", -2);
        chased.application = interviews[0].application.clone().unwrap();
        let sources = PrioritySources {
            interviews,
            applications: vec![chased],
            ..calm()
        };
        assert!(read(&sources).is_empty());
    }

    #[test]
    fn only_a_very_compatible_offer_that_waits_is_to_be_sent() {
        let proposed = |score, created| {
            let applications = vec![saved("Acme", score, created)];
            !read(&PrioritySources {
                applications,
                ..calm()
            })
            .is_empty()
        };
        assert!(proposed(70, -3) && proposed(100, -30));
        assert!(!proposed(69, -3), "not compatible enough");
        assert!(!proposed(90, -2), "the person may be working on it");
        assert!(!proposed(90, -31), "the offer is probably closed");
    }

    #[test]
    fn new_offers_come_after_the_application_to_send() {
        let sources = PrioritySources {
            applications: vec![saved("Acme", 85, -4)],
            skills: vec![skill("Docker", SkillStatus::ToLearn, 2, None)],
            new_offers: 3,
            ..calm()
        };
        let chosen = choose(&sources, today());
        assert_eq!(
            chosen.iter().map(|p| p.kind).collect::<Vec<_>>(),
            [
                PriorityKind::Apply,
                PriorityKind::Offers,
                PriorityKind::Skill
            ]
        );
        assert_eq!(chosen[1].new_offers, Some(3));
        assert!(choose(&calm(), today()).is_empty(), "nothing new");
    }

    #[test]
    fn compatible_offers_take_turns() {
        let sources = PrioritySources {
            applications: vec![saved("A", 90, -10), saved("B", 80, -10)],
            ..calm()
        };
        // Le 14 décembre 2026, celui de A ; le lendemain, celui de B.
        assert_eq!(read_on(&sources, day(0)), ["apply A"]);
        assert_eq!(read_on(&sources, day(1)), ["apply B"]);
        assert_eq!(read_on(&sources, day(2)), ["apply A"]);
    }

    #[test]
    fn a_skill_needs_two_offers_and_an_unfinished_one_goes_first() {
        let with = |skills| read(&PrioritySources { skills, ..calm() });
        use SkillStatus::{Acquired, Ignored, Learning, ToLearn};
        assert_eq!(
            with(vec![
                skill("Rust", Acquired, 9, None),
                skill("Scrum", Ignored, 8, Some(-9)),
                skill("Docker", ToLearn, 2, None),
            ]),
            ["skill Docker"]
        );
        assert!(with(vec![skill("Docker", ToLearn, 1, None)]).is_empty());

        // Commencée, elle passe devant, mais pas le lendemain d'un progrès.
        let learning = |updated| {
            with(vec![
                skill("Docker", ToLearn, 5, None),
                skill("Terraform", Learning, 0, Some(updated)),
            ])
        };
        assert_eq!(learning(-3), ["skill Terraform"]);
        assert!(learning(-2).is_empty());
        let mut practiced = skill("Terraform", Learning, 0, Some(-9));
        practiced.practice = Some(SkillPractice {
            count: 1,
            last_score: 60,
            best_score: 60,
            last_at: moment(-1),
        });
        assert!(with(vec![practiced]).is_empty());
    }

    #[test]
    fn an_empty_profile_comes_before_advice_that_depends_on_it() {
        let mut sources = PrioritySources {
            applications: vec![saved("Acme", 80, -4)],
            skills: vec![skill("Docker", SkillStatus::ToLearn, 3, None)],
            has_profile_skills: false,
            ..calm()
        };
        assert_eq!(read(&sources), ["profile ", "apply Acme"]);

        // En poste, le journal passe avant le profil.
        sources.situation = Situation::Employed;
        assert_eq!(read(&sources), ["apply Acme"]);
    }
}
