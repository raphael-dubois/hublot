//! Listes embarquées dans le binaire (dossier `data/`), et leur format.
//!
//! Chaque fichier est un CSV à points-virgules. Sa première ligne est un
//! commentaire qui commence par la date des données ; les thèmes y sont séparés
//! par des barres verticales.
//!
//! - `france_competences.csv` et `metiers.csv` sont écrits par
//!   `cargo run -p hublot-core --example refresh_certifications` ;
//! - `hublot.csv` est tenu à la main : chaque certification y a été vérifiée
//!   sur son site officiel, à la date indiquée.

use chrono::NaiveDate;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer};

use crate::registry::{Extract, RegistryError};

const REGISTRY: &str = include_str!("../../data/france_competences.csv");
const JOBS: &str = include_str!("../../data/metiers.csv");
const HUBLOT: &str = include_str!("../../data/hublot.csv");

/// Répertoire spécifique de France compétences, à la date de cette version de
/// Hublot.
pub fn registry() -> Extract {
    let (published_on, certifications) = read(REGISTRY);
    let (_, jobs) = read(JOBS);
    Extract {
        published_on,
        certifications,
        jobs,
    }
}

/// Certifications professionnelles mondiales, absentes du registre français.
pub fn hublot() -> Extract {
    let (published_on, certifications) = read(HUBLOT);
    Extract {
        published_on,
        certifications,
        jobs: Vec::new(),
    }
}

/// Lit une liste embarquée. Un test vérifie chacune : elles ne peuvent pas être
/// mal formées à l'exécution.
fn read<T: DeserializeOwned>(list: &str) -> (NaiveDate, Vec<T>) {
    let date = list.get(2..12).and_then(|date| date.parse().ok());
    let rows = csv::ReaderBuilder::new()
        .delimiter(b';')
        .comment(Some(b'#'))
        .from_reader(list.as_bytes())
        .deserialize()
        .collect::<Result<_, _>>();
    (
        date.expect("an embedded list starts with its date"),
        rows.expect("an embedded list is valid"),
    )
}

/// Thèmes d'une ligne : « Anglais|Traduction ».
pub(super) fn topics<'de, D: Deserializer<'de>>(cell: D) -> Result<Vec<String>, D::Error> {
    let cell = String::deserialize(cell)?;
    Ok(cell
        .split('|')
        .filter(|topic| !topic.is_empty())
        .map(str::to_owned)
        .collect())
}

/// Écrit les deux listes tirées du registre : `france_competences.csv`, puis
/// `metiers.csv`.
pub fn write_registry(extract: &Extract) -> Result<(String, String), RegistryError> {
    let certifications = extract.certifications.iter().map(|entry| {
        [
            entry.id.clone(),
            entry.title.clone(),
            entry.issuer.clone().unwrap_or_default(),
            entry.topics.join("|"),
            entry
                .valid_until
                .map(|date| date.to_string())
                .unwrap_or_default(),
            entry.partners.to_string(),
        ]
    });
    let jobs = extract
        .jobs
        .iter()
        .map(|job| [job.title.clone(), job.topics.join("|")]);
    let date = extract.published_on;
    Ok((
        write(
            &format!("# {date} Répertoire spécifique, France compétences"),
            ["id", "title", "issuer", "topics", "valid_until", "partners"],
            certifications,
        )?,
        write(
            &format!("# {date} Métiers du RNCP et leurs thèmes, France compétences"),
            ["title", "topics"],
            jobs,
        )?,
    ))
}

fn write<const N: usize>(
    heading: &str,
    columns: [&str; N],
    rows: impl Iterator<Item = [String; N]>,
) -> Result<String, RegistryError> {
    let mut writer = csv::WriterBuilder::new()
        .delimiter(b';')
        .from_writer(Vec::new());
    writer.write_record(columns)?;
    for row in rows {
        writer.write_record(row)?;
    }
    let body = writer
        .into_inner()
        .map_err(|err| RegistryError::Format(err.to_string()))?;
    // La Licence Ouverte demande de citer la source et la date des données.
    Ok(format!(
        "{heading} (data.gouv.fr, Licence Ouverte 2.0). Généré : ne pas modifier.\n{}",
        String::from_utf8_lossy(&body)
    ))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::registry::Entry;

    #[test]
    fn embedded_lists_are_valid() {
        let (registry, hublot) = (registry(), hublot());
        assert!(registry.certifications.len() > 1_000);
        assert!(registry.jobs.len() > 1_000);
        assert!(hublot.certifications.len() >= 40);

        let all = || registry.certifications.iter().chain(&hublot.certifications);
        let ids: HashSet<&str> = all().map(|entry| entry.id.as_str()).collect();
        assert_eq!(ids.len(), all().count(), "an id is used twice");
        for entry in all() {
            let id = &entry.id;
            assert!(!entry.title.is_empty() && !entry.topics.is_empty(), "{id}");
            assert!(entry.page().starts_with("https://"), "{id}");
            // Un identifiant sert tel quel dans l'adresse d'une route.
            assert!(
                id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
                "{id}"
            );
        }
        // Une certification mondiale a son site, son organisme, et pas d'échéance.
        for entry in &hublot.certifications {
            assert!(
                entry.url.is_some() && entry.issuer.is_some(),
                "{}",
                entry.id
            );
            assert!(!entry.id.starts_with("RS") && entry.valid_until.is_none());
        }
        assert!(registry.certifications.iter().all(|entry| {
            entry.id.starts_with("RS") && entry.valid_until.is_some() && entry.url.is_none()
        }));
    }

    #[test]
    fn written_lists_read_back_the_same() {
        let extract = registry();
        let (certifications, jobs) = write_registry(&extract).unwrap();
        let (date, entries): (_, Vec<Entry>) = read(&certifications);
        assert_eq!(
            (date, entries),
            (extract.published_on, extract.certifications)
        );
        assert_eq!(read(&jobs), (extract.published_on, extract.jobs));
    }
}
