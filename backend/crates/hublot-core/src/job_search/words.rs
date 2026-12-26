//! Les mots de la recherche, et la façon de les demander au service.
//!
//! Règles du service : entre guillemets, tous les mots doivent être là, dans
//! n'importe quel ordre ; `title:` les cherche dans l'intitulé seulement ; `OR`
//! sépare cinq possibilités au plus. Sans guillemets, les derniers mots sont
//! abandonnés quand trop peu d'offres les contiennent.

use std::collections::BTreeSet;

use crate::domain::enums::ContractType;
use crate::domain::similar::title_words;
use crate::job_search::contract;

/// Au-delà, plus aucune annonce ne contient tous les mots.
const MAX_WORDS: usize = 8;

/// Petits mots, « H/F », et ce qui reste de « développeur·euse » une fois coupé.
const SMALL_WORDS: &[&str] = &[
    "de", "du", "des", "d", "la", "le", "les", "l", "un", "une", "et", "en", "à", "a", "au", "aux",
    "ou", "or", "pour", "h", "f", "hf", "fh", "e", "s", "se", "euse", "ne", "ère", "ière", "rice",
    "trice", "ve", "ive",
];

/// Mots qui disent un niveau ou un rôle, pas un métier : « Chargé de facturation »
/// n'est pas proche de « Chargé de communication ».
const VAGUE_WORDS: &str = "adjoint agent aide apprenti alternant assistant chargé chef confirmé \
    conseiller consultant coordinateur directeur employé expert gestionnaire ingénieur junior \
    manager opérateur responsable senior stagiaire technicien";

/// Demande d'offres dont l'intitulé contient ces mots, avec le contrat voulu. Vide si
/// rien n'est demandé.
///
/// Une alternance se dit dans l'intitulé, sous une de ces quatre formes : sur cent
/// annonces dont le texte en parle, quatre ne l'y écrivent pas, et trois de ces quatre
/// n'en sont pas une (« ce poste ne s'adresse pas aux personnes en alternance »).
pub fn in_title(words: &str, contract: Option<ContractType>) -> String {
    let with = |word: &str| format!("{words} {word}").trim().to_owned();
    let titled = |contracts: &[&str]| {
        contracts
            .iter()
            .map(|contract| format!("title:\"{}\"", with(contract)))
            .collect::<Vec<_>>()
            .join(" OR ")
    };
    match contract {
        Some(ContractType::Internship) => titled(&["stage", "stagiaire"]),
        Some(ContractType::Apprenticeship) => {
            titled(&["alternance", "alternant", "apprenti", "apprentissage"])
        }
        // Le contrat est rarement dans l'intitulé : il est cherché partout.
        Some(ContractType::Cdd) => format!("\"{}\"", with("cdd")),
        Some(ContractType::Freelance) => format!("\"{}\"", with("freelance")),
        Some(ContractType::Other) => format!("\"{}\"", with("intérim")),
        Some(ContractType::Cdi) | None if words.is_empty() => String::new(),
        Some(ContractType::Cdi) | None => titled(&[""]),
    }
}

/// Recherche de la personne, prête à être posée au service.
#[derive(Debug)]
pub struct Words {
    kept: Vec<String>,
    /// Les mêmes mots, comparables à ceux d'un intitulé.
    roots: BTreeSet<String>,
    /// Parmi eux, ceux qui disent un métier. Aucun pour « Assistant manager ».
    telling: BTreeSet<String>,
    contract: Option<ContractType>,
}

impl Words {
    pub fn new(query: &str, contract: Option<ContractType>) -> Self {
        // Guillemets, deux-points et tiret de tête ont un sens pour le service.
        let all: Vec<String> = query
            .split(|c: char| c.is_whitespace() || "\"'’:,;()/«»·|".contains(c))
            .map(|word| {
                word.trim_start_matches(|c: char| !(c.is_alphanumeric() || c == '.'))
                    .trim_end_matches(|c: char| !(c.is_alphanumeric() || matches!(c, '+' | '#')))
                    .to_lowercase()
            })
            .filter(|word| word.chars().any(char::is_alphanumeric))
            // Le contrat a sa place dans la demande : « Alternance développeur » ne
            // cherche pas deux fois « alternance ».
            .filter(|word| contract.is_none() || contract::named(word) != contract)
            .collect();
        let useful: Vec<String> = all
            .iter()
            .filter(|word| !SMALL_WORDS.contains(&word.as_str()))
            .cloned()
            .collect();
        let mut kept = if useful.is_empty() { all } else { useful };
        kept.truncate(MAX_WORDS);
        let roots = title_words(&kept.join(" "));
        let telling = &roots - &title_words(VAGUE_WORDS);
        Self {
            kept,
            roots,
            telling,
            contract,
        }
    }

    /// Demande précise : tous les mots dans l'intitulé, avec le contrat voulu.
    pub fn exact(&self) -> String {
        in_title(&self.kept.join(" "), self.contract)
    }

    /// Mots cherchés, comparables à ceux d'un intitulé.
    pub fn roots(&self) -> &BTreeSet<String> {
        &self.roots
    }

    /// Parmi eux, ceux qui disent un métier.
    pub fn telling(&self) -> &BTreeSet<String> {
        &self.telling
    }

    /// Demande plus large, quand la première donne peu. Avec un seul mot, il n'y a
    /// rien à élargir. Le contrat, puis le métier viennent en tête : le service
    /// peut abandonner les derniers mots, pas les premiers.
    pub fn wider(&self) -> Option<String> {
        let contract = match self.contract {
            Some(ContractType::Internship) => "stage ",
            Some(ContractType::Apprenticeship) => "alternance ",
            Some(ContractType::Cdd) => "cdd ",
            Some(ContractType::Freelance) => "freelance ",
            Some(ContractType::Other) => "intérim ",
            Some(ContractType::Cdi) | None => "",
        };
        let vague = |word: &&String| title_words(word).is_disjoint(&self.telling);
        let (last, first): (Vec<&String>, Vec<&String>) = self.kept.iter().partition(vague);
        let words: Vec<&str> = first.into_iter().chain(last).map(String::as_str).collect();
        (self.roots.len() > 1).then(|| format!("{contract}{}", words.join(" ")))
    }

    /// Vrai si l'intitulé contient tous les mots cherchés.
    pub fn all_in(&self, title: &str) -> bool {
        self.roots.is_subset(&title_words(title))
    }

    /// Vrai si l'intitulé contient au moins la moitié des mots cherchés, dont un
    /// qui dit le métier.
    pub fn close_to(&self, title: &str) -> bool {
        let title = title_words(title);
        self.roots.intersection(&title).count() * 2 >= self.roots.len()
            && (self.telling.is_empty() || !self.telling.is_disjoint(&title))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exact(query: &str) -> String {
        Words::new(query, None).exact()
    }

    #[test]
    fn only_useful_words_are_asked() {
        assert_eq!(
            exact("Développeur backend"),
            "title:\"développeur backend\""
        );
        assert_eq!(
            exact("Chef de projet (H/F)"),
            "title:\"chef projet\"",
            "petits mots"
        );
        assert_eq!(
            exact("Chargé·e d'affaires"),
            "title:\"chargé affaires\"",
            "écriture inclusive"
        );
        assert_eq!(exact("C++, .NET ou C#."), "title:\"c++ .net c#\"");
        // Rien d'autre que des petits mots : ils sont gardés.
        assert_eq!(exact("La"), "title:\"la\"");
    }

    #[test]
    fn the_signs_of_the_service_have_no_effect() {
        assert_eq!(
            exact("\" OR title:* -junior \"paris"),
            "title:\"title junior paris\""
        );
        let long = vec!["mot"; 30].join(" ");
        assert_eq!(exact(&long).matches("mot").count(), MAX_WORDS);
    }

    #[test]
    fn the_contract_is_part_of_the_request() {
        let ask = |contract| Words::new("marketing digital", Some(contract)).exact();
        assert_eq!(
            ask(ContractType::Internship),
            "title:\"marketing digital stage\" OR title:\"marketing digital stagiaire\""
        );
        assert_eq!(
            ask(ContractType::Apprenticeship).matches(" OR ").count(),
            3,
            "cinq possibilités au plus"
        );
        assert_eq!(ask(ContractType::Cdd), "\"marketing digital cdd\"");
        assert_eq!(ask(ContractType::Other), "\"marketing digital intérim\"");
        assert_eq!(ask(ContractType::Cdi), "title:\"marketing digital\"");
        assert_eq!(in_title("", None), "");
    }

    #[test]
    fn the_contract_is_asked_once() {
        let apprentice = Some(ContractType::Apprenticeship);
        let words = Words::new("Alternance développeur web", apprentice);
        assert_eq!(
            words.exact(),
            Words::new("développeur web", apprentice).exact()
        );
        assert!(words.all_in("Développeur web en apprentissage (H/F)"));
        // Un autre contrat reste un mot de la recherche.
        let words = Words::new("stage alternance", Some(ContractType::Internship));
        assert!(words.exact().starts_with("title:\"alternance stage\""));
        // Rien d'autre que le contrat : toutes les alternances.
        let words = Words::new("Alternance", apprentice);
        assert!(words.exact().starts_with("title:\"alternance\" OR"));
        assert!(words.all_in("Apprenti boulanger") && words.wider().is_none());
    }

    #[test]
    fn a_single_word_is_never_widened() {
        assert_eq!(Words::new("comptable", None).wider(), None);
        assert_eq!(
            Words::new("comptable général", Some(ContractType::Apprenticeship))
                .wider()
                .as_deref(),
            Some("alternance comptable général")
        );
        // Le métier d'abord : « chargé » peut être abandonné.
        assert_eq!(
            Words::new("Chargé de communication", None)
                .wider()
                .as_deref(),
            Some("communication chargé")
        );
    }

    #[test]
    fn titles_are_compared_whatever_their_spelling() {
        let words = Words::new("développeuse back-end Rust", None);
        assert!(words.all_in("Développeur(se) Backend Rust - Lyon (H/F)"));
        assert!(!words.all_in("Développeur backend Go"));
        assert!(words.close_to("Développeur backend Go"));
        assert!(
            !words.close_to("Développeur mobile"),
            "one word out of three"
        );
    }

    #[test]
    fn a_vague_word_does_not_make_two_jobs_close() {
        let words = Words::new("chargée de communication", None);
        assert!(words.close_to("Responsable communication et marque (H/F)"));
        assert!(!words.close_to("Chargé de facturation"));
        assert!(!Words::new("aide-soignant", None).close_to("Aide de cuisine"));
        // Rien d'autre que des mots vagues : ils suffisent.
        assert!(Words::new("assistant manager", None).close_to("Manager de rayon"));
    }
}
