//! Régénère les métiers du ROME embarqués dans Hublot (`data/metiers.csv`), à partir
//! des données ouvertes de France Travail.
//!
//! ```bash
//! cd backend
//! cargo run --release -p hublot-core --example refresh_trades
//! ```
//!
//! Ce n'est jamais obligatoire : les codes existants ne changent pas. Une liste plus
//! récente ajoute quelques métiers par an.

use std::collections::BTreeMap;
use std::error::Error;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;

use hublot_core::job_search::trades::line;
use reqwest::Client;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use zip::ZipArchive;

/// « Répertoire opérationnel des métiers et des emplois », sur data.gouv.fr.
const EXPORT: &str = "https://api.francetravail.fr/api-nomenclatureemploi/v1/open-data/csv";

#[derive(Deserialize)]
struct Appellation {
    code_rome: String,
    libelle_appellation_long: String,
}

#[derive(Deserialize)]
struct Metier {
    code_rome: String,
    code_rome_parent: String,
    libelle_rome: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder().user_agent("refresh-trades/1.0").build()?;
    let export = client
        .get(EXPORT)
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;
    let mut archive = ZipArchive::new(Cursor::new(export.to_vec()))?;

    // Le code de chaque métier, celui dont il est issu, et tous ses noms.
    let mut trades: BTreeMap<String, (String, String)> = BTreeMap::new();
    for metier in read::<Metier>(&mut archive, "referentiel_code_rome_v")? {
        trades.insert(
            metier.code_rome,
            (metier.code_rome_parent, metier.libelle_rome),
        );
    }
    for name in read::<Appellation>(&mut archive, "referentiel_appellation_v")? {
        if let Some((_, names)) = trades.get_mut(&name.code_rome) {
            names.push(' ');
            names.push_str(&name.libelle_appellation_long);
        }
    }

    // La Licence Ouverte demande de citer la source et la date des données.
    let today = time::OffsetDateTime::now_utc().date();
    let mut list = format!(
        "# {today} Métiers et appellations du ROME, France Travail (data.gouv.fr, Licence \
         Ouverte 2.0). Généré : ne pas modifier.\ncode;parent;words\n"
    );
    for (code, (parent, names)) in &trades {
        list.push_str(&line(code, parent, names));
        list.push('\n');
    }
    fs::write(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("data/metiers.csv"),
        list,
    )?;
    println!("{} métiers.", trades.len());
    Ok(())
}

/// Lignes du fichier de l'archive dont le nom contient `name`.
fn read<T: DeserializeOwned>(
    archive: &mut ZipArchive<Cursor<Vec<u8>>>,
    name: &str,
) -> Result<Vec<T>, Box<dyn Error>> {
    let file = archive
        .file_names()
        .flatten()
        .find(|file| file.contains(name))
        .map(|file| file.into_owned())
        .ok_or("a file is missing in the export")?;
    let mut text = String::new();
    archive.by_name(&file)?.read_to_string(&mut text)?;
    let mut lines = csv::Reader::from_reader(text.as_bytes());
    Ok(lines.deserialize().collect::<Result<_, _>>()?)
}
