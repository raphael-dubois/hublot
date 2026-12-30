//! Lecture d'un CV en PDF, pour remplir le profil (contrat, section 4.3).
//!
//! Gemini lit le fichier tel quel et [`read_cv`] renvoie un profil proposé, que
//! la personne relit avant de l'enregistrer. Le fichier n'est ni conservé ni
//! journalisé, pas plus que ce qu'il contient.
//!
//! La réponse est nettoyée **sans jamais refuser** : une date illisible devient
//! `null`, un texte trop long est coupé, une expérience sans intitulé est
//! écartée. Le résultat passe donc toujours `PUT /api/profile`. Elle est lue
//! comme un JSON quelconque ([`Value`]) pour la même raison : avec un type
//! strict, un seul champ mal écrit ferait perdre tout le CV, et le message
//! d'erreur en citerait un morceau dans les journaux.

use std::collections::HashSet;
use std::time::Duration;

use serde_json::{Value, json};

use crate::ai::context::sanitize;
use crate::ai::service::AiHandle;
use crate::ai::structured::{RequestPart, StructuredRequest};
use crate::domain::profile::{
    CurrentJob, EDUCATION_YEARS, Education, Experience, MAX_ITEMS, ProfileDraft,
};
use crate::domain::skill::{SKILL_NAME_MAX, skill_key};
use crate::domain::validate::{MEDIUM_TEXT_MAX, SHORT_TEXT_MAX, is_valid_month};
use crate::error::{CoreError, CoreResult};
use crate::messages::field as msg;

/// Taille maximale d'un CV : 5 Mo.
pub const MAX_CV_BYTES: usize = 5 * 1024 * 1024;

/// Un PDF s'annonce par cette marque, dans son premier Kio.
const PDF_MARK: &[u8] = b"%PDF-";

/// Délai d'une tentative : recopier un long CV demande plus que les 25 s
/// habituelles. Si le premier modèle échoue vite, le suivant a autant de temps ;
/// s'il épuise ses 60 s, il reste 25 s au suivant avant la fin des 85 s.
const READING_TIMEOUT: Duration = Duration::from_secs(60);

/// Vérifie qu'un fichier est un PDF, d'après son contenu : son nom et son type
/// annoncé ne prouvent rien.
pub fn check_pdf(file: &[u8]) -> CoreResult<()> {
    let start = &file[..file.len().min(1024)];
    if file.is_empty() {
        Err(CoreError::field("file", msg::CV_REQUIRED))
    } else if !start.windows(PDF_MARK.len()).any(|part| part == PDF_MARK) {
        Err(CoreError::field("file", msg::CV_NOT_PDF))
    } else {
        Ok(())
    }
}

/// Propose un profil d'après un CV vérifié par [`check_pdf`].
pub async fn read_cv(ai: &AiHandle, pdf: Vec<u8>) -> CoreResult<ProfileDraft> {
    let request = StructuredRequest {
        task: "read_cv",
        instructions: include_str!("prompts/fr/read_cv.md").to_owned(),
        parts: vec![
            RequestPart::File {
                mime_type: "application/pdf",
                bytes: pdf,
            },
            RequestPart::Instruction("Lis le CV joint et remplis le profil.".to_owned()),
        ],
        schema: schema(),
        temperature: 0.1,
        attempt_timeout: Some(READING_TIMEOUT),
        demo: demo_cv(),
    };
    let answer: Value = ai.ask(&request).await?;
    Ok(clean(&answer))
}

/// Schéma de la réponse. Les listes n'y ont pas de maximum : Gemini recopie le
/// schéma d'un élément autant de fois, et refuse un schéma trop grand.
/// [`clean`] s'en charge.
fn schema() -> Value {
    let text = json!({ "type": "string" });
    let optional = json!({ "type": ["string", "null"] });
    let year = json!({ "type": ["integer", "null"] });
    json!({
        "type": "object",
        "properties": {
            "target_role": optional,
            "experience_level": {
                "type": "string",
                "enum": ["none", "junior", "intermediate", "senior", "unknown"]
            },
            "location": optional,
            "skills": { "type": "array", "items": text },
            "experiences": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "title": text,
                        "company": optional,
                        "start_date": optional,
                        "end_date": optional,
                        "description": optional
                    },
                    "required": ["title", "company", "start_date", "end_date", "description"]
                }
            },
            "education": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "degree": text,
                        "school": optional,
                        "start_year": year,
                        "year": year
                    },
                    "required": ["degree", "school", "start_year", "year"]
                }
            },
            "summary": optional,
            "current_job": {
                "type": "object",
                "properties": { "title": optional, "company": optional, "since": optional },
                "required": ["title", "company", "since"]
            }
        },
        "required": [
            "target_role", "experience_level", "location", "skills", "experiences",
            "education", "summary", "current_job"
        ]
    })
}

/// Applique les règles du profil à la réponse de l'IA. Un champ absent ou d'un
/// type inattendu vaut `Value::Null`, donc `None` ou une liste vide.
fn clean(answer: &Value) -> ProfileDraft {
    ProfileDraft {
        target_role: line(&answer["target_role"], SHORT_TEXT_MAX),
        experience_level: answer["experience_level"]
            .as_str()
            .and_then(|level| level.parse().ok()),
        location: line(&answer["location"], SHORT_TEXT_MAX),
        skills: skills(&answer["skills"]),
        experiences: items(&answer["experiences"], experience),
        education: items(&answer["education"], education),
        summary: paragraph(&answer["summary"]),
        current_job: current_job(&answer["current_job"]),
    }
}

/// Éléments lisibles d'une liste, 50 au plus.
fn items<T>(list: &Value, read: fn(&Value) -> Option<T>) -> Vec<T> {
    let list = list.as_array().into_iter().flatten();
    list.filter_map(read).take(MAX_ITEMS).collect()
}

fn experience(item: &Value) -> Option<Experience> {
    Some(Experience {
        title: Some(line(&item["title"], SHORT_TEXT_MAX)?),
        company: line(&item["company"], SHORT_TEXT_MAX),
        start_date: month(&item["start_date"], "01"),
        end_date: month(&item["end_date"], "12"),
        description: paragraph(&item["description"]),
    })
}

fn education(item: &Value) -> Option<Education> {
    let end = year(&item["year"]);
    Some(Education {
        degree: Some(line(&item["degree"], SHORT_TEXT_MAX)?),
        school: line(&item["school"], SHORT_TEXT_MAX),
        // Un début après la fin est une erreur de lecture : la fin suffit.
        start_year: year(&item["start_year"]).filter(|start| end.is_none_or(|end| *start <= end)),
        year: end,
    })
}

fn current_job(job: &Value) -> Option<CurrentJob> {
    Some(CurrentJob {
        title: Some(line(&job["title"], SHORT_TEXT_MAX)?),
        company: line(&job["company"], SHORT_TEXT_MAX),
        since: month(&job["since"], "01"),
    })
}

/// Compétences, une fois chacune : « K8s » et « Kubernetes » n'en font qu'une.
fn skills(list: &Value) -> Vec<String> {
    let mut known = HashSet::new();
    let names = list.as_array().into_iter().flatten();
    names
        .filter_map(|name| line(name, SKILL_NAME_MAX))
        .filter(|name| known.insert(skill_key(name)))
        .take(MAX_ITEMS)
        .collect()
}

/// Mois `AAAA-MM`. Beaucoup de CV ne donnent que l'année : `if_missing` la
/// complète (janvier pour un début, décembre pour une fin). Illisible : `None`.
fn month(value: &Value, if_missing: &str) -> Option<String> {
    let mut parts = value.as_str()?.trim().split(['-', '/']);
    let year = parts.next()?;
    let month = parts.next().unwrap_or(if_missing);
    Some(format!("{year}-{month:0>2}")).filter(|month| is_valid_month(month))
}

/// Année d'une formation. Illisible ou hors des bornes : `None`.
fn year(value: &Value) -> Option<i32> {
    let year = i32::try_from(value.as_i64()?).ok()?;
    EDUCATION_YEARS.contains(&year).then_some(year)
}

/// Texte d'une seule ligne, coupé à `max` caractères. Vide : `None`.
fn line(value: &Value, max: usize) -> Option<String> {
    cut(&tidy(value.as_str()?), max)
}

/// Texte de plusieurs lignes, coupé à la longueur permise. Vide : `None`.
fn paragraph(value: &Value) -> Option<String> {
    let lines: Vec<String> = value.as_str()?.lines().map(tidy).collect();
    cut(&lines.join("\n"), MEDIUM_TEXT_MAX)
}

/// Retire les caractères invisibles hérités du PDF, les espaces en trop et les
/// adresses web : Hublot n'en affiche jamais une écrite par l'IA. « Booking.com »
/// reste, c'est un employeur.
fn tidy(text: &str) -> String {
    let text = sanitize(text);
    let words = text.split_whitespace().filter(|word| {
        let word = word.to_lowercase();
        !word.contains("://") && !word.contains("www.")
    });
    words.collect::<Vec<_>>().join(" ")
}

fn cut(text: &str, max: usize) -> Option<String> {
    let kept: String = text.trim().chars().take(max).collect();
    let kept = kept.trim_end();
    (!kept.is_empty()).then(|| kept.to_owned())
}

/// CV du mode démo : sans clé, personne ne lit le fichier envoyé.
fn demo_cv() -> Value {
    json!({
        "target_role": "Développeur backend",
        "experience_level": "junior",
        "location": "Lyon",
        "skills": [
            "Rust", "PostgreSQL", "Docker", "API REST", "Git", "Linux",
            "Intégration continue", "Anglais"
        ],
        "experiences": [
            {
                "title": "Développeur backend en alternance",
                "company": "Nordlys",
                "start_date": "2025-09",
                "end_date": null,
                "description": "API de réservation en Rust, utilisée par 40 agences.\nTemps de réponse divisé par deux grâce à un cache."
            },
            {
                "title": "Développeur stagiaire",
                "company": "Acme",
                "start_date": "2025-03",
                "end_date": "2025-08",
                "description": "API REST en Rust, migration PostgreSQL."
            },
            {
                "title": "Assistance informatique",
                "company": "Médiathèque de Bron",
                "start_date": "2023-07",
                "end_date": "2023-08",
                "description": "Accueil du public et dépannage des postes."
            }
        ],
        "education": [
            {
                "degree": "Master 2 Informatique",
                "school": "Université Lumière Lyon 2",
                "start_year": 2024,
                "year": 2026
            },
            {
                "degree": "Licence Informatique",
                "school": "Université Lumière Lyon 2",
                "start_year": 2021,
                "year": 2024
            }
        ],
        "summary": "J'aime les systèmes fiables et les API bien conçues.",
        "current_job": {
            "title": "Développeur backend en alternance",
            "company": "Nordlys",
            "since": "2025-09"
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::gemini::TEXT_ATTEMPT_TIMEOUT;
    use crate::ai::structured::STRUCTURED_DEADLINE;
    use crate::domain::ExperienceLevel;
    use crate::domain::profile::ProfileInput;

    #[test]
    fn a_pdf_is_recognised_by_its_content() {
        assert!(check_pdf(b"%PDF-1.7\n...").is_ok());
        // Quelques octets avant la marque : fréquent, et accepté par les lecteurs.
        let late = [&[b'\n'; 900][..], b"%PDF-1.4"].concat();
        assert!(check_pdf(&late).is_ok());

        let too_late = [&[b'\n'; 1_024][..], b"%PDF-1.4"].concat();
        for (file, message) in [
            (&b""[..], msg::CV_REQUIRED),
            (&b"%PD"[..], msg::CV_NOT_PDF),
            (&b"PK\x03\x04 cv.docx"[..], msg::CV_NOT_PDF),
            (&too_late[..], msg::CV_NOT_PDF),
        ] {
            let refused = check_pdf(file).unwrap_err();
            assert_eq!(refused.details().unwrap()["file"], message);
        }
    }

    /// Relit un brouillon comme le ferait `PUT /api/profile`.
    fn accepted_unchanged(draft: &ProfileDraft) -> bool {
        let json = serde_json::to_value(draft).unwrap();
        let input: ProfileInput = serde_json::from_value(json).unwrap();
        let Ok(saved) = input.validate() else {
            return false;
        };
        let saved = ProfileDraft {
            target_role: saved.target_role,
            experience_level: saved.experience_level,
            location: saved.location,
            skills: saved.skills,
            experiences: saved.experiences,
            education: saved.education,
            summary: saved.summary,
            current_job: saved.current_job,
        };
        saved == *draft
    }

    /// La garantie du module : quoi que réponde l'IA, l'enregistrement accepte
    /// le brouillon tel quel.
    #[test]
    fn the_profile_accepts_whatever_the_ai_answers() {
        let values = [
            Value::Null,
            json!(true),
            json!(-3.5),
            json!(1949),
            json!(2021),
            json!(99_999_999_999_i64),
            json!([]),
            json!({ "title": 3 }),
            json!(""),
            json!(" \n\t "),
            json!("\u{0}\u{200b}\u{ad}"),
            json!("é".repeat(5_001)),
            json!("deux mots ".repeat(501)),
            json!("ligne\n".repeat(900)),
            json!("https://exemple.fr"),
            json!("2021"),
            json!("2021-13"),
            json!("mars 2021"),
            json!("en cours"),
        ];
        for value in &values {
            let with_name = json!({
                "title": "Poste", "degree": "Diplôme", "company": value, "school": value,
                "start_date": value, "end_date": value, "since": value,
                "start_year": value, "year": value, "description": value
            });
            let only_name = json!({ "title": value, "degree": value });
            for answer in [
                value.clone(),
                json!({
                    "target_role": value, "experience_level": value, "location": value,
                    "skills": value, "experiences": value, "education": value,
                    "summary": value, "current_job": value
                }),
                json!({
                    "skills": vec![value; 80], "experiences": vec![&with_name; 80],
                    "education": vec![&with_name; 80], "current_job": with_name
                }),
                json!({
                    "experiences": vec![&only_name; 80], "education": vec![&only_name; 80],
                    "current_job": only_name
                }),
            ] {
                let draft = clean(&answer);
                assert!(accepted_unchanged(&draft), "{answer} -> {draft:?}");
                // PostgreSQL refuse le caractère nul.
                let json = serde_json::to_string(&draft).unwrap();
                assert!(!json.contains("\\u0000"), "{json}");
            }
        }
    }

    #[test]
    fn what_cannot_be_kept_is_dropped_without_losing_the_rest() {
        let draft = clean(&json!({
            "target_role": "  Cheffe de\nprojet  ",
            "experience_level": "unknown",
            "skills": ["Kubernetes", "K8s", " ", "Rust", 3],
            "experiences": [
                { "title": " ", "company": "Sans intitulé" },
                { "title": "Vendeuse", "company": "Booking.com", "start_date": "2019",
                  "end_date": "2020", "description": "Voir https://exemple.fr/moi\n12 ventes par jour" },
                { "title": "Bénévole", "start_date": "2021-3", "end_date": "à ce jour" }
            ],
            "education": [
                { "degree": "Bac", "year": 1949 },
                { "school": "Lycée" },
                { "degree": "Licence", "start_year": 2021, "year": 2024 },
                { "degree": "Master", "start_year": 2024, "year": null },
                { "degree": "BTS", "start_year": 2020, "year": 2018 }
            ],
            "current_job": { "title": null, "company": "Acme", "since": "2020" }
        }));
        assert_eq!(draft.target_role.as_deref(), Some("Cheffe de projet"));
        assert_eq!(draft.experience_level, None);
        assert_eq!(draft.skills, ["Kubernetes", "Rust"]);
        assert_eq!(draft.current_job, None, "a job needs a title");
        assert_eq!(
            serde_json::to_value(&draft.experiences).unwrap(),
            json!([
                {
                    "title": "Vendeuse", "company": "Booking.com", "start_date": "2019-01",
                    "end_date": "2020-12", "description": "Voir\n12 ventes par jour"
                },
                {
                    "title": "Bénévole", "company": null, "start_date": "2021-03",
                    "end_date": null, "description": null
                }
            ])
        );
        assert_eq!(
            serde_json::to_value(&draft.education).unwrap(),
            json!([
                { "degree": "Bac", "school": null, "start_year": null, "year": null },
                { "degree": "Licence", "school": null, "start_year": 2021, "year": 2024 },
                { "degree": "Master", "school": null, "start_year": 2024, "year": null },
                { "degree": "BTS", "school": null, "start_year": null, "year": 2018 }
            ])
        );
    }

    #[test]
    fn lists_keep_fifty_items() {
        let names: Vec<String> = (0..80).map(|i| format!("Outil {i}")).collect();
        let jobs: Vec<Value> = names.iter().map(|name| json!({ "title": name })).collect();
        let draft = clean(&json!({ "skills": names, "experiences": jobs }));
        assert_eq!(draft.skills.len(), MAX_ITEMS);
        assert_eq!(draft.experiences.len(), MAX_ITEMS);
    }

    #[test]
    fn the_demo_cv_already_follows_the_rules() {
        let draft = clean(&demo_cv());
        assert_eq!(draft.experience_level, Some(ExperienceLevel::Junior));
        assert_eq!(serde_json::to_value(&draft).unwrap(), demo_cv());
    }

    #[test]
    fn a_second_model_always_has_time_to_answer() {
        assert!(READING_TIMEOUT + TEXT_ATTEMPT_TIMEOUT <= STRUCTURED_DEADLINE);
    }
}
