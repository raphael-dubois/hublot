//! Régénère la liste du registre embarquée dans Hublot
//! (`data/france_competences.csv`).
//!
//! ```bash
//! cd backend
//! cargo run --release -p hublot-core --example refresh_certifications
//! # ou, à partir d'un export déjà téléchargé :
//! cargo run --release -p hublot-core --example refresh_certifications -- export.zip
//! ```
//!
//! Ce n'est jamais obligatoire : en production, le serveur met le registre à
//! jour chaque semaine. Rafraîchir cette liste de temps en temps donne seulement
//! un meilleur point de départ à une installation neuve.

use std::error::Error;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::Path;

use hublot_core::registry::{self, export, lists};

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let extract = match std::env::args().nth(1) {
        Some(path) => export::read(BufReader::new(File::open(path)?))?,
        None => registry::visit().await?,
    };
    let list = Path::new(env!("CARGO_MANIFEST_DIR")).join("data/france_competences.csv");
    fs::write(list, lists::write_registry(&extract)?)?;
    println!(
        "Registre du {} : {} certifications.",
        extract.published_on,
        extract.certifications.len()
    );
    Ok(())
}
