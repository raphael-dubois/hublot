//! Les métiers du ROME, le répertoire de France Travail : La bonne alternance cherche
//! par code de métier (« M1855 »), pas par mot.
//!
//! `data/metiers.csv` donne, pour chaque code, les mots de toutes ses appellations. Un
//! code convient à une recherche s'ils y sont tous : « Développeur web » donne M1855.
//! C'est large, et c'est voulu : Hublot relit ensuite chaque intitulé.
//! `examples/refresh_trades.rs` régénère la liste (Licence Ouverte).

use std::collections::BTreeSet;

use crate::domain::similar::title_words;

const TRADES: &str = include_str!("../../data/metiers.csv");

/// Métier : son code, celui du métier plus large dont il est issu, et ses mots.
struct Trade {
    code: &'static str,
    parent: &'static str,
    words: &'static str,
}

/// Le répertoire a triplé de taille en 2023. Une offre garde parfois l'ancien code, plus
/// large : le code parent est donc demandé avec les siens.
fn trades() -> impl Iterator<Item = Trade> {
    TRADES.lines().skip(2).map(|line| {
        let mut cells = line.split(';');
        let mut next = || cells.next().expect("an embedded list is valid");
        Trade {
            code: next(),
            parent: next(),
            words: next(),
        }
    })
}

/// Codes des métiers dont une appellation contient tous ces mots.
pub fn codes_with(words: &BTreeSet<String>) -> Vec<&'static str> {
    if words.is_empty() {
        return Vec::new();
    }
    let known = |trade: &Trade| {
        words
            .iter()
            .all(|word| trade.words.split(' ').any(|w| w == word))
    };
    trades().filter(known).map(|trade| trade.code).collect()
}

/// Codes qui commencent ainsi, ou issus d'un code qui commence ainsi.
pub fn codes_under(starts: &[&str]) -> Vec<&'static str> {
    let under = |code: &str| starts.iter().any(|start| code.starts_with(start));
    let fits = |trade: &Trade| under(trade.code) || under(trade.parent);
    trades().filter(fits).map(|trade| trade.code).collect()
}

/// Ces codes, et ceux dont ils sont issus : les plus larges d'abord.
pub fn with_parents(codes: &[&'static str]) -> Vec<&'static str> {
    let parents: BTreeSet<&str> = trades()
        .filter(|trade| codes.contains(&trade.code))
        .map(|trade| trade.parent)
        .collect();
    let others = codes.iter().copied().filter(|code| !parents.contains(code));
    parents.iter().copied().chain(others).collect()
}

/// Ligne de la liste embarquée, écrite avec les appellations d'un métier.
pub fn line(code: &str, parent: &str, names: &str) -> String {
    let words: Vec<String> = title_words(names).into_iter().collect();
    format!("{code};{parent};{}", words.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(query: &str) -> Vec<&'static str> {
        codes_with(&title_words(query))
    }

    #[test]
    fn the_embedded_list_is_valid() {
        assert!(trades().count() > 1_800);
        for Trade {
            code,
            parent,
            words,
        } in trades()
        {
            let valid = |code: &str| {
                code.len() == 5
                    && code.starts_with(|c: char| c.is_ascii_uppercase())
                    && code[1..].bytes().all(|c| c.is_ascii_digit())
            };
            assert!(valid(code) && valid(parent) && !words.is_empty(), "{code}");
        }
    }

    #[test]
    fn a_trade_is_found_by_its_words() {
        for (query, code) in [
            ("Développeuse web", "M1855"),
            ("Développeur back-end", "M1855"),
            ("Technicien informatique", "I1401"),
            ("Assistante RH", "M1501"),
            ("Comptable", "M1203"),
            ("Chargé de communication", "E1112"),
            ("Boulanger", "D1102"),
            ("Contrôleur de gestion", "M1204"),
        ] {
            assert!(codes(query).contains(&code), "{query}: {:?}", codes(query));
        }
        assert!(codes("Consultant Salesforce").is_empty());
        assert!(codes("").is_empty());
    }

    #[test]
    fn a_wide_code_brings_its_own() {
        let informatique = codes_under(&["M1805"]);
        assert!(informatique.contains(&"M1805") && informatique.contains(&"M1855"));
        assert_eq!(
            with_parents(&["M1855", "M1856"]),
            ["M1802", "M1805", "M1855", "M1856"]
        );
    }
}
