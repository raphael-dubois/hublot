//! Compétences : une clé commune à tout Hublot, et leur suivi.
//!
//! Une même compétence apparaît dans le profil, dans les réalisations et dans
//! les annonces, sous des écritures différentes (« K8s », « Kubernetes »).
//! [`skill_key`] leur donne la même clé ; [`build_skills`] rassemble ces sources
//! en un seul suivi, où la personne garde le dernier mot sur le statut.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::domain::application::OfferSkill;
use crate::domain::enums::{SkillImportance, SkillStatus};
use crate::domain::serde_ext::{utc_seconds, utc_seconds_opt};
use crate::domain::validate::required_text;
use crate::error::{CoreResult, Validator};
use crate::messages::field as msg;

/// Longueur maximale d'un nom de compétence (comme dans le profil).
pub const SKILL_NAME_MAX: usize = 80;
/// Nombre maximal de compétences dont une personne choisit le statut.
pub const MAX_TRACKED_SKILLS: i64 = 500;

/// Compétence suivie (`Skill` du contrat).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Skill {
    pub key: String,
    pub name: String,
    pub status: SkillStatus,
    /// Vrai si la personne a choisi le statut, faux s'il est déduit.
    pub tracked: bool,
    pub in_profile: bool,
    pub offers: SkillDemand,
    /// Nombre de réalisations qui la citent.
    pub stories: usize,
    pub practice: Option<SkillPractice>,
    pub plan: Option<SkillPlan>,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub updated_at: Option<OffsetDateTime>,
}

impl Skill {
    /// Faux si seule une réalisation la cite. Cette réalisation vient peut-être
    /// d'une note devenue privée, dont rien ne part chez l'IA ; celles que l'IA
    /// peut lire sont déjà dans son contexte.
    pub fn can_reach_ai(&self) -> bool {
        self.in_profile || self.tracked || self.offers.total > 0
    }
}

/// Candidatures en cours dont l'annonce demande la compétence.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct SkillDemand {
    pub total: usize,
    pub required: usize,
}

impl SkillDemand {
    /// Poids dans le classement : une exigence compte double d'un « plus ».
    fn weight(self) -> usize {
        self.total + self.required
    }
}

/// Résumé des simulations terminées qui travaillaient la compétence.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillPractice {
    pub count: i64,
    pub last_score: i32,
    pub best_score: i32,
    #[serde(serialize_with = "utc_seconds")]
    pub last_at: OffsetDateTime,
}

/// Plan d'apprentissage (stocké en JSONB).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SkillPlan {
    pub steps: Vec<PlanStep>,
    #[serde(
        serialize_with = "utc_seconds",
        deserialize_with = "time::serde::rfc3339::deserialize"
    )]
    pub generated_at: OffsetDateTime,
}

/// Étape d'un plan, que la personne coche.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanStep {
    pub title: String,
    pub detail: String,
    #[serde(default)]
    pub done: bool,
}

/// Réponse de `GET /api/skills`.
#[derive(Debug, Clone, Serialize)]
pub struct SkillsOverview {
    pub items: Vec<Skill>,
    pub total: usize,
    /// Candidatures en cours dont l'annonce a été analysée.
    pub offers_analyzed: i64,
    /// Candidatures en cours dont l'annonce reste à analyser.
    pub offers_todo: i64,
}

/// Compétence dont la personne a choisi le statut (table `tracked_skills`).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct TrackedSkill {
    pub key: String,
    pub name: String,
    pub status: SkillStatus,
    #[sqlx(json(nullable))]
    pub plan: Option<SkillPlan>,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds")]
    pub updated_at: OffsetDateTime,
}

/// Corps de `POST /api/skills`.
#[derive(Debug, Deserialize)]
pub struct NewSkill {
    pub name: Option<String>,
    #[serde(default)]
    pub status: Option<SkillStatus>,
}

impl NewSkill {
    /// Valide l'ajout ; le statut vaut `to_learn` par défaut.
    pub fn validate(self) -> CoreResult<(String, SkillStatus)> {
        let mut v = Validator::new();
        let name = required_text(&mut v, "name", self.name, SKILL_NAME_MAX);
        v.finish()?;
        Ok((name, self.status.unwrap_or(SkillStatus::ToLearn)))
    }
}

/// Corps de `PATCH /api/skills/{key}`.
#[derive(Debug, Default, Deserialize)]
pub struct SkillPatch {
    #[serde(default)]
    pub status: Option<SkillStatus>,
    /// Une case par étape du plan, dans l'ordre.
    #[serde(default)]
    pub steps_done: Option<Vec<bool>>,
}

impl SkillPatch {
    /// Applique la modification sur la compétence : son nouveau statut et son
    /// plan, avec les étapes cochées.
    pub fn apply(self, current: &Skill) -> CoreResult<(SkillStatus, Option<SkillPlan>)> {
        let mut plan = current.plan.clone();
        if let Some(done) = self.steps_done {
            let mut v = Validator::new();
            let steps = plan
                .as_mut()
                .map_or(&mut [][..], |plan| &mut plan.steps[..]);
            v.check(
                !steps.is_empty() && steps.len() == done.len(),
                "steps_done",
                msg::INVALID_VALUE,
            );
            v.finish()?;
            for (step, done) in steps.iter_mut().zip(done) {
                step.done = done;
            }
        }
        Ok((self.status.unwrap_or(current.status), plan))
    }
}

/// Note obtenue sur une compétence à la fin d'une simulation.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct PracticeScore {
    pub name: String,
    pub score: i32,
    pub ended_at: OffsetDateTime,
}

/// Tout ce qui parle des compétences d'une personne.
#[derive(Debug, Default)]
pub struct SkillSources {
    pub profile: Vec<String>,
    /// Compétences citées par chaque réalisation.
    pub stories: Vec<Vec<String>>,
    /// Compétences demandées par chaque annonce d'une candidature en cours.
    pub offers: Vec<Vec<OfferSkill>>,
    pub tracked: Vec<TrackedSkill>,
    /// Entraînements, du plus ancien au plus récent.
    pub practice: Vec<PracticeScore>,
}

/// Ce que les sources disent d'une compétence, avant de décider du statut.
#[derive(Default)]
struct Evidence {
    /// Nom à afficher : le premier trouvé, dans l'ordre des sources.
    name: String,
    in_profile: bool,
    stories: usize,
    demand: SkillDemand,
    /// Annonces dont l'analyse la juge déjà couverte par le profil.
    covered: usize,
    tracked: Option<TrackedSkill>,
    practice: Option<SkillPractice>,
}

/// Rassemble les sources en un suivi, les compétences les plus demandées
/// d'abord. Une compétence nommée deux fois par la même source compte une fois.
pub fn build_skills(sources: SkillSources) -> Vec<Skill> {
    let mut found: HashMap<String, Evidence> = HashMap::new();
    let mut entry = |key: String, name: &str, note: &mut dyn FnMut(&mut Evidence)| {
        let evidence = found.entry(key).or_default();
        if evidence.name.is_empty() {
            evidence.name = name.to_owned();
        }
        note(evidence);
    };

    for skill in sources.tracked {
        let name = skill.name.clone();
        entry(skill.key.clone(), &name, &mut |e| {
            e.tracked = Some(skill.clone())
        });
    }
    for name in &sources.profile {
        entry(skill_key(name), name, &mut |e| e.in_profile = true);
    }
    for story in &sources.stories {
        for (key, name) in distinct(story.iter().map(|name| (skill_key(name), name))) {
            entry(key, name, &mut |e| e.stories += 1);
        }
    }
    for offer in &sources.offers {
        for (_, skill) in distinct(offer.iter().map(|skill| (skill.key.clone(), skill))) {
            entry(skill.key.clone(), &skill.name, &mut |e| {
                e.demand.total += 1;
                e.demand.required += usize::from(skill.importance == SkillImportance::Required);
                e.covered += usize::from(skill.covered);
            });
        }
    }
    // Un entraînement complète une compétence du suivi, il n'en ajoute pas : une
    // candidature close emporte les siennes.
    for session in &sources.practice {
        if let Some(evidence) = found.get_mut(&skill_key(&session.name)) {
            evidence.add_practice(session);
        }
    }

    let mut skills: Vec<Skill> = found
        .into_iter()
        .map(|(key, evidence)| evidence.into_skill(key))
        .collect();
    skills.sort_by(|a, b| {
        (b.offers.weight().cmp(&a.offers.weight()))
            .then_with(|| b.offers.total.cmp(&a.offers.total))
            .then_with(|| a.key.cmp(&b.key))
    });
    skills
}

/// Garde la première valeur de chaque clé.
fn distinct<T>(items: impl Iterator<Item = (String, T)>) -> Vec<(String, T)> {
    let mut kept: Vec<(String, T)> = Vec::new();
    for (key, value) in items {
        if !kept.iter().any(|(known, _)| *known == key) {
            kept.push((key, value));
        }
    }
    kept
}

impl Evidence {
    /// Compte un entraînement de plus, le plus récent jusqu'ici.
    fn add_practice(&mut self, session: &PracticeScore) {
        let (count, best_score) = self
            .practice
            .as_ref()
            .map_or((0, session.score), |known| (known.count, known.best_score));
        self.practice = Some(SkillPractice {
            count: count + 1,
            last_score: session.score,
            best_score: best_score.max(session.score),
            last_at: session.ended_at,
        });
    }

    fn into_skill(self, key: String) -> Skill {
        let covered_by_most = self.covered * 2 > self.demand.total;
        let deduced = if self.in_profile || self.stories > 0 || covered_by_most {
            SkillStatus::Acquired
        } else {
            SkillStatus::ToLearn
        };
        Skill {
            key,
            name: self.name,
            status: self.tracked.as_ref().map_or(deduced, |t| t.status),
            tracked: self.tracked.is_some(),
            in_profile: self.in_profile,
            offers: self.demand,
            stories: self.stories,
            practice: self.practice,
            updated_at: self.tracked.as_ref().map(|t| t.updated_at),
            plan: self.tracked.and_then(|t| t.plan),
        }
    }
}

/// Écritures différentes d'une même compétence : clé brute → clé retenue.
const ALIASES: &[(&str, &str)] = &[
    ("k8s", "kubernetes"),
    ("postgres", "postgresql"),
    ("js", "javascript"),
    ("ts", "typescript"),
    ("golang", "go"),
    ("node", "nodejs"),
    ("reactjs", "react"),
    ("vuejs", "vue"),
    ("angularjs", "angular"),
    ("amazon-web-services", "aws"),
    ("google-cloud-platform", "google-cloud"),
    ("gcp", "google-cloud"),
    ("microsoft-azure", "azure"),
    ("rest", "api-rest"),
    ("rest-api", "api-rest"),
    ("rest-apis", "api-rest"),
    ("apis-rest", "api-rest"),
    ("api-restful", "api-rest"),
    ("ci-cd-pipelines", "ci-cd"),
    ("cicd", "ci-cd"),
    ("ms-excel", "excel"),
    ("microsoft-excel", "excel"),
    ("powerbi", "power-bi"),
    ("microsoft-power-bi", "power-bi"),
    ("english", "anglais"),
    ("spanish", "espagnol"),
    ("german", "allemand"),
    ("project-management", "gestion-de-projet"),
    ("gestion-de-projets", "gestion-de-projet"),
    ("teamwork", "travail-en-equipe"),
];

/// Clé d'une compétence : minuscules, sans accent ni ponctuation, mots reliés
/// par un tiret, synonymes courants réunis.
///
/// `C++`, `C#` et `.NET` gardent ce qui les distingue (`cplusplus`, `csharp`,
/// `dotnet`), et une précision entre parenthèses est ignorée : la clé peut
/// servir telle quelle dans une adresse.
pub fn skill_key(name: &str) -> String {
    let name = name.trim();
    let main = match name.find('(') {
        Some(at) if at > 0 => &name[..at],
        _ => name,
    };
    let mut key = String::with_capacity(main.len());
    // Vrai quand un séparateur précède le prochain caractère utile.
    let mut gap = false;
    let mut buffer = [0; 4];
    for c in main.chars().flat_map(char::to_lowercase) {
        let text = match c {
            '+' => "plus",
            '#' => "sharp",
            // « .NET » en début de mot, mais « Node.js » en un seul mot.
            '.' if key.is_empty() || gap => "dot",
            '.' => continue,
            _ => match unaccented(c) {
                Some(text) => text,
                None if c.is_alphanumeric() => c.encode_utf8(&mut buffer),
                None => {
                    gap = true;
                    continue;
                }
            },
        };
        if gap && !key.is_empty() {
            key.push('-');
        }
        gap = false;
        key.push_str(text);
    }
    if key.is_empty() {
        return name.to_lowercase();
    }
    match ALIASES.iter().find(|(raw, _)| *raw == key) {
        Some((_, kept)) => (*kept).to_owned(),
        None => key,
    }
}

/// Lettre accentuée du français (et de ses voisins) sans son accent.
pub(crate) fn unaccented(c: char) -> Option<&'static str> {
    Some(match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => "a",
        'ç' => "c",
        'è' | 'é' | 'ê' | 'ë' => "e",
        'ì' | 'í' | 'î' | 'ï' => "i",
        'ñ' => "n",
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' => "o",
        'ù' | 'ú' | 'û' | 'ü' => "u",
        'ý' | 'ÿ' => "y",
        'œ' => "oe",
        'æ' => "ae",
        // Accent séparé de sa lettre (texte copié depuis macOS ou un PDF).
        '\u{0300}'..='\u{036F}' => "",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use time::SignedDuration;

    use super::*;

    fn names(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| (*v).to_owned()).collect()
    }

    fn asked(name: &str, importance: SkillImportance, covered: bool) -> OfferSkill {
        OfferSkill {
            key: skill_key(name),
            name: name.to_owned(),
            importance,
            covered,
        }
    }

    fn tracked(name: &str, status: SkillStatus) -> TrackedSkill {
        TrackedSkill {
            key: skill_key(name),
            name: name.to_owned(),
            status,
            plan: None,
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        }
    }

    fn find<'a>(skills: &'a [Skill], key: &str) -> &'a Skill {
        skills.iter().find(|s| s.key == key).unwrap()
    }

    #[test]
    fn the_same_skill_gets_the_same_key() {
        for (a, b) in [
            ("Kubernetes", "K8s"),
            ("PostgreSQL", " postgres "),
            ("API REST", "REST API"),
            ("Node.js", "node"),
            ("CI/CD", "ci cd"),
            ("Gestion de projets", "gestion de projet"),
            ("Kubernetes (K8s)", "kubernetes"),
            // « é » en un caractère, puis en deux (texte copié depuis un PDF).
            ("Comptabilité", "Comptabilite\u{301}"),
        ] {
            assert_eq!(skill_key(a), skill_key(b), "{a} / {b}");
        }
    }

    #[test]
    fn close_names_stay_different() {
        let keys: Vec<String> = ["C", "C++", "C#", "Java", "JavaScript", ".NET", "Net"]
            .iter()
            .map(|name| skill_key(name))
            .collect();
        let mut unique = keys.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(unique.len(), keys.len(), "{keys:?}");
    }

    #[test]
    fn keys_are_safe_in_an_address() {
        for name in [
            "C++",
            "C#",
            ".NET",
            "Travail d'équipe",
            "SaaS / B2B",
            "R&D",
            "Cœur de métier",
        ] {
            let key = skill_key(name);
            assert!(
                key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
                "{name} -> {key}"
            );
        }
        // Rien à garder : la clé n'est jamais vide.
        assert_eq!(skill_key("★"), "★");
    }

    #[test]
    fn status_is_deduced_from_what_hublot_knows() {
        use SkillImportance::{NiceToHave, Required};
        let skills = build_skills(SkillSources {
            profile: names(&["Rust"]),
            stories: vec![names(&["Docker", "docker"])],
            offers: vec![
                vec![
                    asked("Kubernetes", Required, false),
                    asked("Rust", Required, true),
                ],
                vec![
                    asked("K8s", NiceToHave, false),
                    asked("Conception d'API", Required, true),
                ],
            ],
            ..SkillSources::default()
        });

        let kubernetes = find(&skills, "kubernetes");
        assert_eq!(kubernetes.status, SkillStatus::ToLearn);
        assert_eq!(
            kubernetes.offers,
            SkillDemand {
                total: 2,
                required: 1
            }
        );
        assert!(!kubernetes.tracked && !kubernetes.in_profile);
        // La plus demandée vient d'abord.
        assert_eq!(skills[0].key, "kubernetes");

        assert_eq!(find(&skills, "rust").status, SkillStatus::Acquired);
        assert!(find(&skills, "rust").in_profile);
        // Une réalisation qui la cite deux fois compte une fois.
        assert_eq!(find(&skills, "docker").stories, 1);
        assert_eq!(find(&skills, "docker").status, SkillStatus::Acquired);
        // Couverte d'après l'analyse, même sans être écrite au profil.
        assert_eq!(
            find(&skills, "conception-d-api").status,
            SkillStatus::Acquired
        );
    }

    #[test]
    fn the_most_requested_come_first() {
        use SkillImportance::{NiceToHave, Required};
        let skills = build_skills(SkillSources {
            offers: vec![
                vec![
                    asked("Agile", Required, false),
                    asked("Anglais", NiceToHave, false),
                ],
                vec![
                    asked("Anglais", NiceToHave, false),
                    asked("Kubernetes", Required, false),
                    asked("Azure", NiceToHave, false),
                ],
                vec![asked("Kubernetes", NiceToHave, false)],
            ],
            ..SkillSources::default()
        });
        let order: Vec<&str> = skills.iter().map(|skill| skill.key.as_str()).collect();
        // Une exigence vaut deux « plus » ; à égalité, le nombre d'annonces décide.
        assert_eq!(order, ["kubernetes", "anglais", "agile", "azure"]);
    }

    #[test]
    fn the_person_has_the_last_word() {
        let skills = build_skills(SkillSources {
            profile: names(&["Rust"]),
            offers: vec![vec![asked("Scala", SkillImportance::Required, false)]],
            tracked: vec![
                tracked("Rust", SkillStatus::Learning),
                tracked("Scala", SkillStatus::Ignored),
                tracked("Couture", SkillStatus::ToLearn),
            ],
            ..SkillSources::default()
        });
        assert_eq!(find(&skills, "rust").status, SkillStatus::Learning);
        assert_eq!(find(&skills, "scala").status, SkillStatus::Ignored);
        assert!(find(&skills, "couture").tracked);
        assert_eq!(find(&skills, "couture").offers, SkillDemand::default());
    }

    #[test]
    fn practice_sums_up_the_interviews_that_targeted_the_skill() {
        let day = |day: i64| OffsetDateTime::UNIX_EPOCH + SignedDuration::days(day);
        let session = |name: &str, score, ended| PracticeScore {
            name: name.to_owned(),
            score,
            ended_at: day(ended),
        };
        let skills = build_skills(SkillSources {
            profile: names(&["Rust"]),
            tracked: vec![tracked("Kubernetes", SkillStatus::Learning)],
            practice: vec![
                session("Kubernetes", 48, 1),
                session("K8s", 81, 2),
                session("Cobol", 90, 3),
                session("Kubernetes", 62, 4),
            ],
            ..SkillSources::default()
        });
        assert_eq!(
            find(&skills, "kubernetes").practice,
            Some(SkillPractice {
                count: 3,
                last_score: 62,
                best_score: 81,
                last_at: day(4),
            })
        );
        assert_eq!(find(&skills, "rust").practice, None);
        // S'entraîner ne fait pas entrer une compétence dans le suivi.
        assert!(skills.iter().all(|skill| skill.key != "cobol"));
    }

    #[test]
    fn steps_are_checked_only_with_a_matching_plan() {
        let mut skill = build_skills(SkillSources {
            tracked: vec![tracked("Scala", SkillStatus::Learning)],
            ..SkillSources::default()
        })
        .remove(0);
        let check = |done: &[bool]| SkillPatch {
            status: None,
            steps_done: Some(done.to_vec()),
        };
        assert!(check(&[true]).apply(&skill).is_err(), "no plan yet");

        let step = |title: &str| PlanStep {
            title: title.to_owned(),
            detail: String::new(),
            done: false,
        };
        skill.plan = Some(SkillPlan {
            steps: vec![step("Lire"), step("Pratiquer")],
            generated_at: OffsetDateTime::now_utc(),
        });
        assert!(check(&[true]).apply(&skill).is_err(), "one box is missing");
        let (status, plan) = check(&[true, false]).apply(&skill).unwrap();
        assert_eq!(status, SkillStatus::Learning);
        let done: Vec<bool> = plan.unwrap().steps.iter().map(|s| s.done).collect();
        assert_eq!(done, [true, false]);
    }
}
