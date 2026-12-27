//! Filtrer ses candidatures : paramètres de la liste, tris, et nombre de
//! candidatures derrière chaque choix (facettes).

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serialize, de};
use time::Date;

use crate::domain::enums::{ApplicationSource, ApplicationStatus, ContractType, RemotePolicy};
use crate::domain::serde_ext::{comma_list, empty_as_no_date, empty_as_none};
use crate::domain::validate::SHORT_TEXT_MAX;

/// Tri de la liste des candidatures (`?sort=`). Les valeurs vides viennent en
/// dernier.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ApplicationSort {
    /// Dernières modifiées d'abord (défaut).
    #[default]
    UpdatedDesc,
    /// Dernières créées d'abord.
    CreatedDesc,
    /// Dernières envoyées d'abord.
    AppliedDesc,
    /// Relance la plus proche d'abord.
    FollowUpAsc,
    /// Meilleure compatibilité d'abord.
    ScoreDesc,
    /// Entreprises par ordre alphabétique.
    CompanyAsc,
}

impl FromStr for ApplicationSort {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "updated_desc" => Ok(Self::UpdatedDesc),
            "created_desc" => Ok(Self::CreatedDesc),
            "applied_desc" => Ok(Self::AppliedDesc),
            "follow_up_asc" => Ok(Self::FollowUpAsc),
            "score_desc" => Ok(Self::ScoreDesc),
            "company_asc" => Ok(Self::CompanyAsc),
            other => Err(format!("unknown sort `{other}`")),
        }
    }
}

/// Où en est la relance (`?follow_up=`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FollowUpFilter {
    /// Candidature envoyée, à relancer aujourd'hui ou plus tôt.
    Due,
    /// Une date de relance est prévue.
    Planned,
    /// Aucune date de relance.
    Unset,
}

impl FromStr for FollowUpFilter {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "due" => Ok(Self::Due),
            "planned" => Ok(Self::Planned),
            "none" => Ok(Self::Unset),
            other => Err(format!("unknown follow-up `{other}`")),
        }
    }
}

/// Choix proposé par un filtre : une valeur de l'énumération, ou « non
/// renseigné ».
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice<T> {
    Value(T),
    Unset,
}

/// Écriture de [`Choice::Unset`], dans une adresse comme dans les facettes.
const UNSET: &str = "none";

impl<T: FromStr> FromStr for Choice<T> {
    type Err = T::Err;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            UNSET => Ok(Self::Unset),
            value => value.parse().map(Self::Value),
        }
    }
}

impl<T: fmt::Display> fmt::Display for Choice<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Value(value) => value.fmt(f),
            Self::Unset => f.write_str(UNSET),
        }
    }
}

/// Filtres et tri de `GET /api/applications`, communs à la liste, aux facettes
/// et aux filtres enregistrés. Ils se cumulent ; une liste vide ne filtre rien,
/// et une liste de plusieurs valeurs accepte l'une d'elles.
#[derive(Debug, Default, Deserialize)]
pub struct ApplicationFilter {
    #[serde(default, deserialize_with = "comma_list")]
    pub status: Vec<ApplicationStatus>,
    #[serde(default, deserialize_with = "comma_list")]
    pub contract_type: Vec<Choice<ContractType>>,
    #[serde(default, deserialize_with = "comma_list")]
    pub source: Vec<Choice<ApplicationSource>>,
    #[serde(default, deserialize_with = "comma_list")]
    pub remote_policy: Vec<Choice<RemotePolicy>>,
    /// Clés des compétences demandées par l'annonce.
    #[serde(default, deserialize_with = "comma_list")]
    pub skill: Vec<String>,
    #[serde(default, deserialize_with = "percentage")]
    pub min_score: Option<i32>,
    /// Dates d'envoi, bornes comprises.
    #[serde(default, deserialize_with = "empty_as_no_date")]
    pub applied_from: Option<Date>,
    #[serde(default, deserialize_with = "empty_as_no_date")]
    pub applied_to: Option<Date>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub follow_up: Option<FollowUpFilter>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub analysis_todo: Option<bool>,
    /// Mots cherchés, qui doivent tous être trouvés.
    #[serde(default, deserialize_with = "search_words")]
    pub q: Vec<String>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub sort: Option<ApplicationSort>,
}

impl ApplicationFilter {
    /// Noms des paramètres lus par ce type : un filtre enregistré n'en contient
    /// pas d'autres.
    pub const PARAMS: [&str; 12] = [
        "status",
        "contract_type",
        "source",
        "remote_policy",
        "skill",
        "min_score",
        "applied_from",
        "applied_to",
        "follow_up",
        "analysis_todo",
        "q",
        "sort",
    ];
}

/// Compatibilité minimale, de 0 à 100.
fn percentage<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<i32>, D::Error> {
    match empty_as_none(deserializer)? {
        Some(value) if !(0..=100).contains(&value) => {
            Err(de::Error::custom("expected a value between 0 and 100"))
        }
        value => Ok(value),
    }
}

/// Mots d'une recherche, sans doublon. Les plus longs d'abord : souvent plus
/// rares, ils écartent une candidature sans qu'il faille chercher les suivants.
fn search_words<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<String>, D::Error> {
    let text = Option::<String>::deserialize(deserializer)?.unwrap_or_default();
    // Chaque mot relit les annonces : sans limite, une recherche bloquerait la base.
    if text.chars().count() > SHORT_TEXT_MAX {
        return Err(de::Error::custom("search text is too long"));
    }
    let mut words: Vec<String> = text.split_whitespace().map(str::to_owned).collect();
    words.sort_by(|a, b| b.len().cmp(&a.len()).then_with(|| a.cmp(b)));
    words.dedup();
    Ok(words)
}

/// Page demandée et forme de la réponse (`?view=&limit=&offset=`).
#[derive(Debug, Default, Deserialize)]
pub struct ApplicationListParams {
    #[serde(default, deserialize_with = "empty_as_none")]
    pub view: Option<ApplicationView>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub limit: Option<i64>,
    #[serde(default, deserialize_with = "empty_as_none")]
    pub offset: Option<i64>,
}

/// Forme des candidatures d'une liste. Sans précision, elles sont complètes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApplicationView {
    /// Sans les textes longs (`ApplicationSummary`).
    Summary,
}

impl FromStr for ApplicationView {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "summary" => Ok(Self::Summary),
            other => Err(format!("unknown view `{other}`")),
        }
    }
}

/// Nombre maximal de compétences proposées par les facettes.
const MAX_SKILL_FACETS: usize = 30;

/// Nombre de candidatures derrière chaque choix de filtre.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ApplicationFacets {
    pub status: BTreeMap<String, i64>,
    pub contract_type: BTreeMap<String, i64>,
    pub source: BTreeMap<String, i64>,
    pub remote_policy: BTreeMap<String, i64>,
    /// Les plus demandées d'abord.
    pub skills: Vec<SkillFacet>,
}

/// Compétence demandée par des annonces, et leur nombre.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkillFacet {
    pub key: String,
    pub name: String,
    pub count: i64,
}

/// Une ligne lue en base : une facette, l'une de ses valeurs et son nombre.
#[derive(Debug, sqlx::FromRow)]
pub struct FacetCount {
    pub facet: String,
    pub key: String,
    /// Nom de la compétence (vide pour les autres facettes).
    pub name: String,
    pub count: i64,
}

impl ApplicationFacets {
    /// Assemble les lignes lues en base, triées par clé puis du nom le plus
    /// courant au moins courant : selon les annonces, une même compétence
    /// s'écrit parfois de plusieurs façons.
    ///
    /// Une compétence choisie par la personne reste proposée, même si trente
    /// autres sont plus demandées : il faut pouvoir la retirer.
    pub fn from_counts(rows: Vec<FacetCount>, chosen_skills: &[String]) -> Self {
        let mut facets = Self {
            status: zeros(ApplicationStatus::ALL),
            contract_type: zeros_and_unset(ContractType::ALL),
            source: zeros_and_unset(ApplicationSource::ALL),
            remote_policy: zeros_and_unset(RemotePolicy::ALL),
            skills: Vec::new(),
        };
        for row in rows {
            let counts = match row.facet.as_str() {
                "status" => &mut facets.status,
                "contract_type" => &mut facets.contract_type,
                "source" => &mut facets.source,
                "remote_policy" => &mut facets.remote_policy,
                _ => {
                    match facets.skills.last_mut() {
                        Some(skill) if skill.key == row.key => skill.count += row.count,
                        _ => facets.skills.push(SkillFacet {
                            key: row.key,
                            name: row.name,
                            count: row.count,
                        }),
                    }
                    continue;
                }
            };
            counts.insert(row.key, row.count);
        }
        // Tri stable : à nombre égal, l'ordre alphabétique reste.
        facets.skills.sort_by_key(|skill| Reverse(skill.count));
        let shown = facets.skills.len().min(MAX_SKILL_FACETS);
        let others = facets.skills.split_off(shown);
        facets.skills.extend(
            others
                .into_iter()
                .filter(|skill| chosen_skills.contains(&skill.key)),
        );
        facets
    }
}

/// Un compte à zéro pour chaque valeur d'une énumération.
fn zeros<T: fmt::Display>(values: &[T]) -> BTreeMap<String, i64> {
    values.iter().map(|value| (value.to_string(), 0)).collect()
}

/// Comme [`zeros`], avec les candidatures où l'information n'est pas renseignée.
fn zeros_and_unset<T: fmt::Display>(values: &[T]) -> BTreeMap<String, i64> {
    let mut counts = zeros(values);
    counts.insert(UNSET.to_owned(), 0);
    counts
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(facet: &str, key: &str, name: &str, count: i64) -> FacetCount {
        FacetCount {
            facet: facet.to_owned(),
            key: key.to_owned(),
            name: name.to_owned(),
            count,
        }
    }

    #[test]
    fn facets_list_every_value_even_at_zero() {
        let facets = ApplicationFacets::from_counts(
            vec![
                count("status", "applied", "", 4),
                count("source", "none", "", 2),
            ],
            &[],
        );
        assert_eq!(facets.status.len(), ApplicationStatus::ALL.len());
        assert_eq!(facets.status["applied"], 4);
        assert_eq!(facets.status["offer"], 0);
        assert_eq!(facets.source.len(), ApplicationSource::ALL.len() + 1);
        assert_eq!(facets.source["none"], 2);
        assert_eq!(facets.remote_policy["none"], 0);
        assert!(facets.skills.is_empty());
    }

    #[test]
    fn a_skill_written_two_ways_counts_once_under_its_usual_name() {
        let facets = ApplicationFacets::from_counts(
            vec![
                count("skill", "docker", "Docker", 4),
                count("skill", "kubernetes", "Kubernetes", 3),
                count("skill", "kubernetes", "K8s", 2),
            ],
            &[],
        );
        let skills: Vec<(&str, i64)> = facets
            .skills
            .iter()
            .map(|skill| (skill.name.as_str(), skill.count))
            .collect();
        assert_eq!(skills, [("Kubernetes", 5), ("Docker", 4)]);
    }

    #[test]
    fn only_the_most_asked_skills_are_listed_with_the_chosen_ones() {
        let rows = || {
            (0..40)
                .map(|i| count("skill", &format!("skill-{i:02}"), "Nom", 40 - i))
                .collect()
        };
        let facets = ApplicationFacets::from_counts(rows(), &[]);
        assert_eq!(facets.skills.len(), MAX_SKILL_FACETS);
        assert_eq!(facets.skills[0].key, "skill-00");

        let chosen = ["skill-03".to_owned(), "skill-38".to_owned()];
        let facets = ApplicationFacets::from_counts(rows(), &chosen);
        assert_eq!(facets.skills.len(), MAX_SKILL_FACETS + 1);
        assert_eq!(facets.skills.last().unwrap().key, "skill-38");
    }
}
