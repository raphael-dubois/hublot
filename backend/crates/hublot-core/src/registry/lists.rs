//! Listes embarquées dans le binaire (dossier `data/`), et leur format.
//!
//! Chaque fichier est un CSV à points-virgules. Sa première ligne est un
//! commentaire qui commence par la date des données ; les thèmes y sont séparés
//! par des barres verticales.
//!
//! - `france_competences.csv` est écrit par
//!   `cargo run -p hublot-core --example refresh_certifications` ;
//! - `hublot.csv` est tenu à la main : chaque certification y a été vérifiée
//!   sur son site officiel, à la date indiquée. Une certification mondiale se
//!   prépare partout : elle y compte pour 300 organismes.

use serde::{Deserialize, Deserializer};

use crate::registry::{Extract, RegistryError};

const REGISTRY: &str = include_str!("../../data/france_competences.csv");
const HUBLOT: &str = include_str!("../../data/hublot.csv");

/// Répertoire spécifique de France compétences, à la date de cette version de
/// Hublot.
pub fn registry() -> Extract {
    read(REGISTRY)
}

/// Certifications professionnelles mondiales, absentes du registre français.
pub fn hublot() -> Extract {
    read(HUBLOT)
}

/// Lit une liste embarquée. Un test vérifie chacune : elles ne peuvent pas être
/// mal formées à l'exécution.
fn read(list: &str) -> Extract {
    let date = list.get(2..12).and_then(|date| date.parse().ok());
    let rows = csv::ReaderBuilder::new()
        .delimiter(b';')
        .comment(Some(b'#'))
        .from_reader(list.as_bytes())
        .deserialize()
        .collect::<Result<_, _>>();
    Extract {
        published_on: date.expect("an embedded list starts with its date"),
        certifications: rows.expect("an embedded list is valid"),
    }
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

/// Écrit `france_competences.csv`.
pub fn write_registry(extract: &Extract) -> Result<String, RegistryError> {
    let mut writer = csv::WriterBuilder::new()
        .delimiter(b';')
        .from_writer(Vec::new());
    writer.write_record(["id", "title", "issuer", "topics", "valid_until", "partners"])?;
    for entry in &extract.certifications {
        writer.write_record([
            &entry.id,
            &entry.title,
            entry.issuer.as_deref().unwrap_or_default(),
            &entry.topics.join("|"),
            &entry
                .valid_until
                .map(|date| date.to_string())
                .unwrap_or_default(),
            &entry.partners.to_string(),
        ])?;
    }
    let rows = writer
        .into_inner()
        .map_err(|err| RegistryError::Format(err.to_string()))?;
    // La Licence Ouverte demande de citer la source et la date des données.
    Ok(format!(
        "# {} Répertoire spécifique, France compétences (data.gouv.fr, Licence Ouverte 2.0). \
         Généré : ne pas modifier.\n{}",
        extract.published_on,
        String::from_utf8_lossy(&rows)
    ))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn embedded_lists_are_valid() {
        let (registry, hublot) = (registry(), hublot());
        assert!(registry.certifications.len() > 1_000);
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
    fn a_written_list_reads_back_the_same() {
        let extract = registry();
        assert_eq!(read(&write_registry(&extract).unwrap()), extract);
    }
}
