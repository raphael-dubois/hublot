//! Liens du fichier : seule une adresse en `http(s)` en devient un, et elle y
//! arrive intacte.
//!
//! `rust_xlsxwriter` encode une deuxième fois une adresse déjà encodée :
//! « d%C3%A9veloppeur » devient « d%25C3%25A9veloppeur », et le lien ne mène
//! plus nulle part. LinkedIn écrit pourtant ainsi les accents de ses annonces.
//! Une adresse où il reconnaît un code propre à Excel, comme `%7B`, passe telle
//! quelle : [`MARK`] lui en montre un, et [`without_marks`] le retire à la fin.

use std::io::{Cursor, Read, Write};

use rust_xlsxwriter::{Url, XlsxError};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

/// Longueur maximale d'une adresse : Excel en accepte 2 079 caractères, dont
/// ceux du repère.
const LINK_MAX: usize = 2_000;
const MARK: &str = "%7Bhublot%7D";
/// Caractères qu'Excel encode dans une adresse, alors qu'un navigateur les y
/// laisse.
const TO_ENCODE: &[char] = &['[', ']', '{', '}', '^', '`', '|', '\\'];

/// Lien vers cette adresse, montré par le nom du site (« linkedin.com »), ou
/// `None` si elle doit rester un simple texte.
pub fn link(address: &str) -> Option<Url> {
    let url = reqwest::Url::parse(address).ok()?;
    let mut target = url.to_string();
    for c in TO_ENCODE {
        target = target.replace(*c, &format!("%{:02X}", u32::from(*c)));
    }
    if !matches!(url.scheme(), "http" | "https") || target.len() > LINK_MAX {
        return None;
    }
    let site = url.host_str()?;
    let target = target.replacen("://", &format!("://{MARK}"), 1);
    Some(Url::new(target).set_text(site.strip_prefix("www.").unwrap_or(site)))
}

/// Recopie un fichier Excel en retirant les repères de ses liens.
pub fn without_marks(file: Vec<u8>) -> Result<Vec<u8>, XlsxError> {
    let mut source = ZipArchive::new(Cursor::new(file))?;
    let mut copy = ZipWriter::new(Cursor::new(Vec::new()));
    for index in 0..source.len() {
        let mut part = source.by_index(index)?;
        let name = part.name()?.into_owned();
        // Les adresses sont rangées à part, dans les fichiers `.rels`.
        if name.ends_with(".rels") {
            let mut links = String::new();
            part.read_to_string(&mut links)?;
            copy.start_file(name, SimpleFileOptions::default())?;
            copy.write_all(links.replace(MARK, "").as_bytes())?;
        } else {
            copy.raw_copy_file(part)?;
        }
    }
    Ok(copy.finish()?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_become_links() {
        assert!(link("https://example.com/annonce/42").is_some());
        assert!(link("http://example.com").is_some());
        for address in [
            "ftp://example.com/annonce",
            "javascript:alert(1)",
            "file:///C:/annonce.xlsx",
            "mailto:rh@example.com",
            "internal:Candidatures!A1",
            "example.com",
            "",
        ] {
            assert!(link(address).is_none(), "{address}");
        }
    }

    #[test]
    fn an_address_too_long_for_excel_stays_a_text() {
        let long = |length| format!("https://example.com/{}", "a".repeat(length));
        assert!(link(&long(1_900)).is_some());
        assert!(link(&long(2_100)).is_none());
        // Une fois encodé, un accent prend six caractères.
        assert!(link(&long(1_900).replace("aa", "éa")).is_none());
    }
}
