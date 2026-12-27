//! Régénère les communes embarquées dans Hublot (`data/communes.csv` et
//! `data/departements.csv`), à partir de geo.api.gouv.fr.
//!
//! ```bash
//! cd backend
//! cargo run --release -p hublot-core --example refresh_towns
//! ```
//!
//! Ce n'est jamais obligatoire : le découpage change une fois par an, au 1er janvier,
//! et une liste plus ancienne ignore seulement les dernières communes fusionnées.

use std::collections::HashMap;
use std::error::Error;
use std::fs;
use std::path::Path;

use reqwest::Client;
use serde::Deserialize;
use serde::de::DeserializeOwned;

const API: &str = "https://geo.api.gouv.fr";
const FIELDS: &str = "fields=nom,code,codesPostaux,centre,population&format=json";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Commune {
    nom: String,
    code: String,
    codes_postaux: Vec<String>,
    centre: Centre,
    population: Option<u32>,
}

#[derive(Deserialize)]
struct Centre {
    /// Longitude, puis latitude.
    coordinates: [f64; 2],
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Departement {
    nom: String,
    code: String,
    code_region: String,
}

#[derive(Deserialize)]
struct Region {
    nom: String,
    code: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder().user_agent("refresh-towns/1.0").build()?;

    let regions: Vec<Region> = get(&client, "regions?fields=nom,code").await?;
    let regions: HashMap<String, String> = regions
        .into_iter()
        .map(|region| (region.code, region.nom))
        .collect();
    let mut departments: Vec<Departement> =
        get(&client, "departements?fields=nom,code,codeRegion").await?;
    departments.sort_by(|a, b| a.code.cmp(&b.code));

    let mut towns: Vec<Commune> = get(&client, &format!("communes?{FIELDS}")).await?;
    let districts = format!("communes?type=arrondissement-municipal&{FIELDS}");
    towns.extend(get::<Vec<Commune>>(&client, &districts).await?);
    // Les collectivités hors département (Polynésie, Nouvelle-Calédonie…) : le service
    // d'offres les range avec les pays étrangers.
    towns.retain(|town| {
        !town.codes_postaux.is_empty()
            && departments
                .iter()
                .any(|known| town.code.starts_with(&known.code))
    });
    towns.sort_by(|a, b| a.code.cmp(&b.code));

    // La Licence Ouverte demande de citer la source et la date des données.
    let today = time::OffsetDateTime::now_utc().date();
    let head = |what: &str| {
        format!(
            "# {today} {what}, geo.api.gouv.fr (Licence Ouverte 2.0). Généré : ne pas modifier."
        )
    };
    let mut lines = vec![
        head("Départements de France"),
        "code;name;region".to_owned(),
    ];
    for Departement {
        nom,
        code,
        code_region,
    } in &departments
    {
        lines.push(format!("{code};{nom};{}", regions[code_region]));
    }
    write("departements.csv", &lines)?;

    let mut lines = vec![
        head("Communes de France, et arrondissements de Paris, Lyon et Marseille"),
        "code;name;postal_codes;latitude;longitude;population".to_owned(),
    ];
    for town in &towns {
        let [longitude, latitude] = town.centre.coordinates;
        // Au millième de degré, une centaine de mètres. Sans virgule, la liste est plus
        // courte : elle est dans le binaire.
        let short = |degrees: f64| (degrees * 1_000.0).round();
        lines.push(format!(
            "{};{};{};{};{};{}",
            town.code,
            // « Paris 11e Arrondissement » se dit « Paris 11e ».
            town.nom.trim_end_matches(" Arrondissement"),
            town.codes_postaux.join("|"),
            short(latitude),
            short(longitude),
            town.population.unwrap_or_default(),
        ));
    }
    write("communes.csv", &lines)?;
    println!(
        "{} communes, {} départements.",
        towns.len(),
        departments.len()
    );
    Ok(())
}

async fn get<T: DeserializeOwned>(client: &Client, path: &str) -> reqwest::Result<T> {
    let response = client.get(format!("{API}/{path}")).send().await?;
    response.error_for_status()?.json().await
}

fn write(name: &str, lines: &[String]) -> std::io::Result<()> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("data")
        .join(name);
    fs::write(path, lines.join("\n") + "\n")
}
