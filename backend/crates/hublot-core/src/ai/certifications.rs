//! Conseils de certifications (`POST /api/certifications/recommend`).
//!
//! Le serveur présélectionne des certifications réelles dans son catalogue
//! ([`shortlist`]), l'IA choisit parmi elles et dit pourquoi. Tout ce qu'elle
//! renvoie est vérifié : un identifiant hors de la présélection est ignoré, une
//! compétence inconnue de la personne aussi.

use std::fmt::Write as _;

use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;

use crate::ai::context::level_label;
use crate::ai::reply_guard::ReplyGuard;
use crate::ai::service::AiService;
use crate::ai::structured::{RequestPart, StructuredRequest};
use crate::domain::certification::{CertificationsOverview, MAX_RECOMMENDATIONS, Recommendation};
use crate::domain::profile::Profile;
use crate::domain::skill::{Skill, skill_key};
use crate::domain::user::User;
use crate::domain::{CertificationStatus, Language, SkillStatus};
use crate::error::CoreResult;
use crate::registry::shortlist::{Need, Pick, shortlist};
use crate::repo::{self, certifications as repo_certifications};

/// Compétences à développer prises en compte, les plus demandées d'abord.
const MAX_TO_LEARN: usize = 12;
/// Compétences déjà acquises que l'on peut chercher à prouver.
const MAX_ACQUIRED: usize = 6;
/// Compétences citées pour une certification.
const MAX_PROVEN_SKILLS: usize = 3;
/// Longueur maximale d'une raison (caractères).
const MAX_REASON_CHARS: usize = 300;

/// Réponse de l'IA, avant vérification.
#[derive(Debug, Deserialize)]
struct Answer {
    recommendations: Vec<Draft>,
}

#[derive(Debug, Deserialize)]
struct Draft {
    id: String,
    reason: String,
    #[serde(default)]
    skills: Vec<String>,
}

/// Ce que l'on sait de la personne pour la conseiller.
struct Person {
    profile: Profile,
    to_learn: Vec<Skill>,
    acquired: Vec<Skill>,
}

/// Remplace les conseils de la personne par de nouveaux.
pub async fn recommend(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
) -> CoreResult<CertificationsOverview> {
    repo::storage::ensure_room(pool, user.id).await?;
    let handle = ai.acquire(pool, user.id).await?;

    let profile = repo::profiles::get(pool, user.id).await?;
    let skills = repo::skills::overview(pool, user.id).await?.items;
    // Calculée avant l'appel : si la personne change quelque chose pendant que
    // l'IA répond, ces conseils seront déjà à refaire.
    let basis = repo_certifications::basis(profile.target_role.as_deref(), &skills);
    let person = Person::new(profile, skills);

    let needs = needs(pool, &person).await?;
    let catalogue = repo::catalogue::candidates(pool, user.id).await?;
    let picks = shortlist(&catalogue, &needs);
    if picks.is_empty() {
        // Rien à étudier (profil vide, métier inconnu du catalogue) : inutile de
        // solliciter la clé de la personne. On réessaiera à sa prochaine visite.
        repo_certifications::forget_recommendations(pool, user.id).await?;
        return repo_certifications::overview(pool, user.id).await;
    }

    let known = repo_certifications::list(pool, user.id).await?;
    let mut data = person.describe();
    for (title, status) in [
        ("Certifications obtenues", CertificationStatus::Passed),
        (
            "Certifications en préparation",
            CertificationStatus::Planned,
        ),
    ] {
        let titles: Vec<&str> = (known.iter())
            .filter(|item| item.status == status)
            .map(|item| item.certification.title.as_str())
            .collect();
        if !titles.is_empty() {
            let _ = writeln!(data, "\n## {title}\n- {}", titles.join("\n- "));
        }
    }
    let demo = demo_answer(&picks, &needs, &person);
    let answer: Answer = handle
        .ask(&StructuredRequest {
            task: "recommend_certifications",
            instructions: include_str!("prompts/fr/recommend_certifications.md").to_owned(),
            parts: vec![
                RequestPart::Data(data),
                RequestPart::Data(describe_picks(&picks)),
                RequestPart::Instruction(
                    "Choisis les certifications les plus utiles à cette personne.".to_owned(),
                ),
            ],
            schema: schema(&picks),
            temperature: 0.2,
            attempt_timeout: None,
            demo,
        })
        .await?;
    let recommendations = verified(answer, &picks, &needs, &person);
    repo_certifications::save_recommendations(pool, user.id, &basis, &recommendations).await?;
    repo_certifications::overview(pool, user.id).await
}

impl Person {
    fn new(profile: Profile, skills: Vec<Skill>) -> Self {
        let (mut to_learn, mut acquired): (Vec<Skill>, Vec<Skill>) = skills
            .into_iter()
            .filter(|skill| skill.status != SkillStatus::Ignored)
            .partition(repo_certifications::is_to_learn);
        // Le suivi est déjà trié : les plus demandées par les annonces d'abord.
        to_learn.truncate(MAX_TO_LEARN);
        acquired.truncate(MAX_ACQUIRED);
        Self {
            profile,
            to_learn,
            acquired,
        }
    }

    fn skills(&self) -> impl Iterator<Item = &Skill> {
        self.to_learn.iter().chain(&self.acquired)
    }

    /// Compétence de la personne qui porte ce nom, s'il y en a une.
    fn skill(&self, name: &str) -> Option<&Skill> {
        let key = skill_key(name);
        self.skills().find(|skill| skill.key == key)
    }

    /// Ce que l'IA lit de la personne : ni son nom, ni ses textes.
    fn describe(&self) -> String {
        let mut out = String::from("## Personne\n");
        if let Some(role) = &self.profile.target_role {
            let _ = writeln!(out, "- Poste visé : {role}");
        }
        if let Some(level) = self.profile.experience_level {
            let _ = writeln!(out, "- Niveau : {}", level_label(level, Language::Fr));
        }
        for (title, skills) in [
            ("Compétences à développer", &self.to_learn),
            ("Compétences acquises", &self.acquired),
        ] {
            if skills.is_empty() {
                continue;
            }
            let _ = writeln!(out, "\n## {title}");
            for skill in skills {
                let _ = match skill.offers.total {
                    0 => writeln!(out, "- {}", skill.name),
                    total => writeln!(out, "- {} (annonces : {total})", skill.name),
                };
            }
        }
        out
    }
}

/// Ce que l'on cherche dans le catalogue, du plus important au moins important :
/// les compétences à développer, les thèmes du poste visé, puis les compétences
/// acquises que l'on peut prouver.
async fn needs(pool: &PgPool, person: &Person) -> CoreResult<Vec<Need>> {
    let names = |skills: &[Skill]| -> Vec<String> {
        skills.iter().map(|skill| skill.name.clone()).collect()
    };
    let mut labels = names(&person.to_learn);
    if let Some(role) = &person.profile.target_role {
        labels.push(role.clone());
        labels.extend(repo::catalogue::job_topics(pool, role).await?);
    }
    labels.extend(names(&person.acquired));
    let roots = repo::catalogue::roots(pool, &labels).await?;
    Ok(labels
        .into_iter()
        .zip(roots)
        .map(|(label, roots)| Need { label, roots })
        .collect())
}

fn describe_picks(picks: &[Pick<'_>]) -> String {
    let mut out = String::from("## Certifications disponibles\n");
    for Pick { candidate, .. } in picks {
        let _ = writeln!(
            out,
            "- {} : {} ({}). Thèmes : {}",
            candidate.id,
            candidate.title,
            candidate
                .issuer
                .as_deref()
                .unwrap_or("organisme non précisé"),
            candidate.topics.join(", ")
        );
    }
    out
}

/// Schéma de la réponse : seuls les identifiants de la présélection sont permis.
fn schema(picks: &[Pick<'_>]) -> serde_json::Value {
    let ids: Vec<&str> = picks
        .iter()
        .map(|pick| pick.candidate.id.as_str())
        .collect();
    json!({
        "type": "object",
        "properties": {
            "recommendations": {
                "type": "array",
                "maxItems": MAX_RECOMMENDATIONS,
                "items": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "enum": ids },
                        "reason": { "type": "string" },
                        "skills": {
                            "type": "array",
                            "maxItems": MAX_PROVEN_SKILLS,
                            "items": { "type": "string" }
                        }
                    },
                    "required": ["id", "reason", "skills"]
                }
            }
        },
        "required": ["recommendations"]
    })
}

/// Vérifie la réponse : seulement des certifications présélectionnées, une fois
/// chacune, avec une raison sans lien et des compétences que la personne connaît.
fn verified(
    answer: Answer,
    picks: &[Pick<'_>],
    needs: &[Need],
    person: &Person,
) -> Vec<Recommendation> {
    let mut kept: Vec<Recommendation> = Vec::new();
    for draft in answer.recommendations {
        let Some(pick) = picks.iter().find(|pick| pick.candidate.id == draft.id) else {
            tracing::warn!("the ai answered a certification outside the shortlist");
            continue;
        };
        if kept.iter().any(|known| known.id == draft.id) {
            continue;
        }
        let mut skills: Vec<String> = Vec::new();
        for skill in draft.skills.iter().filter_map(|name| person.skill(name)) {
            if !skills.contains(&skill.name) {
                skills.push(skill.name.clone());
            }
        }
        skills.truncate(MAX_PROVEN_SKILLS);
        let reason = clean_reason(&draft.reason);
        kept.push(Recommendation {
            id: draft.id,
            reason: if reason.is_empty() {
                default_reason(&needs[pick.need], person)
            } else {
                reason
            },
            skills,
        });
    }
    kept.truncate(MAX_RECOMMENDATIONS);
    kept
}

/// Une phrase bornée, sans adresse web ni demande de secret : les annonces
/// lues par l'IA peuvent être piégées.
fn clean_reason(reason: &str) -> String {
    let mut guard = ReplyGuard::default();
    guard.push(reason);
    guard.finish();
    let words: Vec<&str> = guard.text().split_whitespace().collect();
    words.join(" ").chars().take(MAX_REASON_CHARS).collect()
}

/// Raison bâtie avec les données de la personne : en mode démo, et si l'IA n'en
/// donne pas.
fn default_reason(need: &Need, person: &Person) -> String {
    let Some(skill) = person.skill(&need.label) else {
        return "Elle est reconnue pour le poste que vous visez.".to_owned();
    };
    let why = match skill.offers.total {
        0 if repo_certifications::is_to_learn(skill) => "que vous voulez développer".to_owned(),
        0 => "de votre profil".to_owned(),
        1 => "demandée par une de vos annonces".to_owned(),
        total => format!("demandée par {total} de vos annonces"),
    };
    format!("Elle prouve « {} », une compétence {why}.", skill.name)
}

/// Réponse du mode démo : la meilleure certification de chacun des premiers
/// besoins.
fn demo_answer(picks: &[Pick<'_>], needs: &[Need], person: &Person) -> serde_json::Value {
    let mut covered: Vec<usize> = Vec::new();
    let mut recommendations = Vec::new();
    for pick in picks {
        if covered.contains(&pick.need) || recommendations.len() == MAX_RECOMMENDATIONS - 1 {
            continue;
        }
        covered.push(pick.need);
        let need = &needs[pick.need];
        let skills: Vec<&str> = (person.skill(&need.label).iter())
            .map(|skill| skill.name.as_str())
            .collect();
        recommendations.push(json!({
            "id": pick.candidate.id,
            "reason": default_reason(need, person),
            "skills": skills
        }));
    }
    json!({ "recommendations": recommendations })
}
