//! Le contrat d'une offre, lu dans son intitulé puis dans son texte : ce que le
//! service en dit (« full_time », « contract ») ne distingue pas un CDI d'un
//! CDD.

use crate::domain::enums::ContractType;
use crate::domain::similar::plain_words;

/// Mots d'un intitulé qui donnent le contrat.
const IN_TITLE: &[(&str, ContractType)] = &[
    ("alternance", ContractType::Apprenticeship),
    ("alternant", ContractType::Apprenticeship),
    ("alternante", ContractType::Apprenticeship),
    ("alternants", ContractType::Apprenticeship),
    ("apprenti", ContractType::Apprenticeship),
    ("apprentie", ContractType::Apprenticeship),
    ("apprentissage", ContractType::Apprenticeship),
    ("professionnalisation", ContractType::Apprenticeship),
    ("stage", ContractType::Internship),
    ("stagiaire", ContractType::Internship),
    ("internship", ContractType::Internship),
    ("intern", ContractType::Internship),
    ("freelance", ContractType::Freelance),
    ("cdd", ContractType::Cdd),
    ("cdi", ContractType::Cdi),
    ("interim", ContractType::Other),
    ("interimaire", ContractType::Other),
];

/// Expressions d'un texte qui le donnent. « Stage » et « alternance » n'en font
/// pas partie : un texte les cite surtout pour l'expérience demandée.
const IN_TEXT: &[(&str, ContractType)] = &[
    ("cdi", ContractType::Cdi),
    ("duree indeterminee", ContractType::Cdi),
    ("cdd", ContractType::Cdd),
    ("duree determinee", ContractType::Cdd),
    ("interim", ContractType::Other),
    ("interimaire", ContractType::Other),
    ("freelance", ContractType::Freelance),
    ("contrat d apprentissage", ContractType::Apprenticeship),
    (
        "contrat de professionnalisation",
        ContractType::Apprenticeship,
    ),
    ("contrat en alternance", ContractType::Apprenticeship),
    ("convention de stage", ContractType::Internship),
];

/// Mots qui relient deux contrats dans une énumération.
const LINKS: &[&str] = &["et", "ou", "en", "de", "des", "un", "l"];

/// Contrat que ces mots nomment : « Alternance développeur web » cherche une alternance,
/// même si la personne n'a pas choisi de contrat.
pub fn named(query: &str) -> Option<ContractType> {
    plain_words(query)
        .split(' ')
        .find_map(|word| find(IN_TITLE, word))
}

/// Contrat de l'offre, `None` si elle ne le dit pas clairement. Quand un
/// intitulé en propose plusieurs (« Stage ou alternance »), celui que la
/// personne cherche est retenu.
pub fn read(title: &str, text: &str, wanted: Option<ContractType>) -> Option<ContractType> {
    let title = plain_words(title);
    let offered: Vec<ContractType> = title
        .split(' ')
        .filter_map(|word| find(IN_TITLE, word))
        .collect();
    if !offered.is_empty() {
        let chosen = wanted.filter(|contract| offered.contains(contract));
        return chosen.or(offered.first().copied());
    }
    in_text(&plain_words(
        &text.replace("C.D.I", "CDI").replace("C.D.D", "CDD"),
    ))
}

/// Premier contrat du texte, hors énumération : une agence qui recrute « en
/// intérim, CDD et CDI » se présente, elle ne décrit pas le poste. Ensuite, le
/// premier est le bon : « CDD de six mois, possibilité de CDI ».
fn in_text(text: &str) -> Option<ContractType> {
    let words: Vec<&str> = text.split(' ').collect();
    // Position du premier mot, de celui qui suit le dernier, et contrat.
    let mut found: Vec<(usize, usize, ContractType)> = Vec::new();
    for start in 0..words.len() {
        for (expression, contract) in IN_TEXT {
            let length = expression.split(' ').count();
            let same = words
                .get(start..start + length)
                .is_some_and(|slice| slice.iter().copied().eq(expression.split(' ')));
            if same {
                found.push((start, start + length, *contract));
            }
        }
    }
    let listed = |a: &(usize, usize, ContractType), b: &(usize, usize, ContractType)| {
        a.2 != b.2 && b.0 - a.1 <= 3 && words[a.1..b.0].iter().all(|word| LINKS.contains(word))
    };
    (0..found.len())
        .find(|&i| {
            let after_another = i > 0 && listed(&found[i - 1], &found[i]);
            let before_another = i + 1 < found.len() && listed(&found[i], &found[i + 1]);
            !after_another && !before_another
        })
        .map(|i| found[i].2)
}

fn find(list: &[(&str, ContractType)], word: &str) -> Option<ContractType> {
    list.iter()
        .find(|(known, _)| *known == word)
        .map(|(_, contract)| *contract)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_title_comes_first() {
        let read = |title: &str| read(title, "Poste en CDI.", None);
        assert_eq!(
            read("Assistant marketing (H/F) - Alternance"),
            Some(ContractType::Apprenticeship)
        );
        assert_eq!(read("Stagiaire en droit"), Some(ContractType::Internship));
        assert_eq!(read("Comptable CDD 6 mois"), Some(ContractType::Cdd));
        assert_eq!(read("Cariste - Intérim"), Some(ContractType::Other));
        assert_eq!(read("Comptable"), Some(ContractType::Cdi));
    }

    #[test]
    fn a_search_can_name_its_contract() {
        assert_eq!(
            named("Alternance développeur web"),
            Some(ContractType::Apprenticeship)
        );
        assert_eq!(named("Stagiaire RH"), Some(ContractType::Internship));
        assert_eq!(named("Développeur web"), None);
    }

    #[test]
    fn a_title_with_two_contracts_keeps_the_one_wanted() {
        let title = "Assistant marketing - Stage OU Alternance";
        assert_eq!(
            read(title, "", Some(ContractType::Apprenticeship)),
            Some(ContractType::Apprenticeship)
        );
        assert_eq!(read(title, "", None), Some(ContractType::Internship));
    }

    #[test]
    fn the_first_contract_of_the_text_is_kept() {
        for (text, expected) in [
            (
                "CDD de six mois, avec une possibilité de CDI.",
                Some(ContractType::Cdd),
            ),
            (
                "Contrat à durée indéterminée, à temps plein.",
                Some(ContractType::Cdi),
            ),
            ("Contrat : C.D.I.", Some(ContractType::Cdi)),
            (
                "Vous serez en contrat d'apprentissage.",
                Some(ContractType::Apprenticeship),
            ),
            // L'expérience demandée n'est pas le contrat proposé.
            ("Une première expérience, stage ou alternance.", None),
            ("Rien n'est dit.", None),
        ] {
            assert_eq!(read("Comptable", text, None), expected, "{text}");
        }
    }

    #[test]
    fn an_agency_that_introduces_itself_says_nothing_of_the_job() {
        let agency = "Notre agence vous accompagne en intérim, CDD ou CDI dans le BTP.";
        assert_eq!(read("Maçon", agency, None), None);
        let then = format!("{agency} Pour notre client, une mission d'intérim de deux mois.");
        assert_eq!(read("Maçon", &then, None), Some(ContractType::Other));
        assert_eq!(read("Maçon", "Recrutements CDI/CDD.", None), None);
    }
}
