//! Mode démo de la lecture d'une annonce : retrouve de vraies valeurs dans le
//! texte avec quelques mots courants. Sans IA, donc toujours la même réponse.
//!
//! La recherche se fait ligne par ligne et reste volontairement simple : elle
//! rend la démonstration crédible, elle ne remplace pas Gemini.

use serde_json::{Value, json};

/// Réponse simulée, au même format que celle de l'IA.
pub fn read(text: &str) -> Value {
    let first_in = |find: fn(&str) -> Option<String>| text.lines().find_map(find);
    json!({
        "company": labelled(text, &["entreprise", "société", "company"])
            .or_else(|| first_in(company_after_chez))
            .or_else(|| first_in(company_that_hires)),
        "job_title": labelled(text, &["poste", "intitulé", "intitulé du poste", "job title"])
            .or_else(|| title_line(text))
            .or_else(|| first_in(title_in_sentence)),
        "contract_type": contract(text),
        "location": labelled(text, &["lieu", "localisation", "location"])
            .or_else(|| first_in(city)),
        "remote_policy": remote(text),
        "salary": text.lines().find_map(salary),
    })
}

/// « Lieu : Lyon » : la valeur qui suit l'un de ces mots en début de ligne.
fn labelled(text: &str, labels: &[&str]) -> Option<String> {
    text.lines().find_map(|line| {
        let (label, value) = line.split_once(':')?;
        let known = labels.contains(&label.trim().to_lowercase().as_str());
        (known && !value.trim().is_empty()).then(|| value.trim().to_owned())
    })
}

const HIRING_VERBS: &[&str] = &[
    "recrute",
    "recherche",
    "cherche",
    "recrutons",
    "recherchons",
    "cherchons",
];

/// Position du verbe dans « Acme recrute un développeur… » : un article le suit,
/// contrairement à « la recherche active ».
fn hiring_verb(words: &[&str]) -> Option<usize> {
    words.windows(2).position(|pair| {
        HIRING_VERBS.contains(&pair[0].to_lowercase().as_str())
            && ["un", "une", "un(e)", "son", "sa"].contains(&pair[1])
    })
}

/// Vrai pour un mot à majuscule que rien ne ponctue : « Océane », pas « Lyon. ».
fn is_name(word: &str) -> bool {
    word.starts_with(char::is_uppercase) && word.ends_with(char::is_alphanumeric)
}

/// Mots qui se suivent tant que `keep` est vrai, jusqu'à la ponctuation.
fn phrase(words: &[&str], keep: impl Fn(&str) -> bool) -> Option<String> {
    let mut kept: Vec<&str> = Vec::new();
    for word in words {
        let bare = word.trim_end_matches([',', '.', ';', ':', '!', '?']);
        if bare.is_empty() || !keep(bare) {
            break;
        }
        kept.push(bare);
        if bare != *word {
            break;
        }
    }
    (!kept.is_empty()).then(|| kept.join(" "))
}

fn words(line: &str) -> Vec<&str> {
    line.split_whitespace().collect()
}

/// « …chez Océane Logistique, vous… »
fn company_after_chez(line: &str) -> Option<String> {
    let words = words(line);
    (0..words.len())
        .filter(|&at| words[at].to_lowercase() == "chez")
        .find_map(|at| phrase(&words[at + 1..], is_name))
}

/// « Océane Logistique recrute un… »
fn company_that_hires(line: &str) -> Option<String> {
    let words = words(line);
    let before = &words[..hiring_verb(&words)?];
    let start = before
        .iter()
        .rposition(|word| !is_name(word))
        .map_or(0, |at| at + 1);
    let name = before[start..].join(" ");
    let pronoun = ["", "nous", "on", "il", "elle"].contains(&name.to_lowercase().as_str());
    (!pronoun).then_some(name)
}

/// La première ligne, quand elle ressemble à un titre et non à une phrase.
fn title_line(text: &str) -> Option<String> {
    let line = text.lines().map(str::trim).find(|line| !line.is_empty())?;
    let is_title = line.chars().count() <= 90
        && !line.contains(':')
        && !line.ends_with('.')
        && hiring_verb(&words(line)).is_none();
    is_title.then(|| line.to_owned())
}

/// « …recrute un développeur backend Rust pour… »
fn title_in_sentence(line: &str) -> Option<String> {
    const NEXT: &[&str] = &[
        "pour", "chez", "en", "à", "au", "afin", "qui", "avec", "dans", "basé", "basée",
    ];
    let words = words(line);
    let after = hiring_verb(&words)? + 2;
    let title = phrase(&words[after..], |word| !NEXT.contains(&word))?;
    let mut letters = title.chars();
    let first = letters.next()?;
    Some(first.to_uppercase().chain(letters).collect())
}

/// « …basé à Lyon », « …CDI à Lyon », « Acme recrute un développeur à Lyon ».
/// Ailleurs, « à » n'annonce pas toujours une ville (« formation à React »).
fn city(line: &str) -> Option<String> {
    const BEFORE: &[&str] = &[
        "basé",
        "basée",
        "situé",
        "située",
        "bureaux",
        "poste",
        "cdi",
        "cdd",
        "stage",
        "alternance",
    ];
    let words = words(line);
    let verb = hiring_verb(&words).unwrap_or(words.len());
    let in_hiring_sentence =
        |at: usize| verb < at && !words[verb..at].iter().any(|word| word.ends_with('.'));
    (1..words.len())
        .filter(|&at| words[at] == "à")
        .filter(|&at| {
            in_hiring_sentence(at) || BEFORE.contains(&words[at - 1].to_lowercase().as_str())
        })
        .find_map(|at| phrase(&words[at + 1..], is_name))
}

/// Le premier contrat nommé : « stage pouvant déboucher sur un CDI » reste un
/// stage.
fn contract(text: &str) -> Option<&'static str> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .find_map(|word| match word {
            "cdi" => Some("cdi"),
            "cdd" => Some("cdd"),
            "stage" | "stagiaire" => Some("internship"),
            "alternance" | "alternant" | "apprentissage" => Some("apprenticeship"),
            "freelance" => Some("freelance"),
            _ => None,
        })
}

/// Du plus précis au plus vague : « pas de télétravail » avant « télétravail ».
const REMOTE: &[(&str, &str)] = &[
    ("pas de télétravail", "onsite"),
    ("sans télétravail", "onsite"),
    ("100 % télétravail", "remote"),
    ("100% télétravail", "remote"),
    ("télétravail complet", "remote"),
    ("télétravail total", "remote"),
    ("full remote", "remote"),
    ("hybride", "hybrid"),
    ("télétravail", "hybrid"),
    ("présentiel", "onsite"),
    ("sur site", "onsite"),
];

fn remote(text: &str) -> Option<&'static str> {
    let text = text.to_lowercase();
    REMOTE
        .iter()
        .find(|(clue, _)| text.contains(clue))
        .map(|(_, policy)| *policy)
}

/// Premier montant d'une ligne qui peut être un salaire : « 38-42 k€ »,
/// « 38 000 € à 42 000 € ». Un ticket restaurant à 9 € n'en est pas un.
fn salary(line: &str) -> Option<String> {
    let in_amount = |c: char| {
        c.is_ascii_digit()
            || c.is_whitespace()
            || matches!(c, 'k' | 'K' | '€' | '-' | '–' | 'à' | '.' | ',')
    };
    line.replace("euros", "€")
        .split(|c| !in_amount(c))
        .find_map(|run| {
            let run = &run[..run.rfind('€')? + '€'.len_utf8()];
            let amount = run.trim_start_matches(|c: char| !c.is_ascii_digit());
            let digits = amount.chars().filter(char::is_ascii_digit).count();
            let thousands = amount.contains(['k', 'K']) && digits > 0;
            (thousands || digits >= 4).then(|| amount.to_owned())
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_labelled_offer_is_read_field_by_field() {
        let offer = "Développeur backend Rust (H/F)\n\nEntreprise : Océane Logistique\nLieu : Lyon 7e\n\
                     Contrat : CDI\nSalaire : 38 à 42 k€ brut annuel\n\nDeux jours de télétravail par semaine.";
        assert_eq!(
            read(offer),
            json!({
                "company": "Océane Logistique", "job_title": "Développeur backend Rust (H/F)",
                "contract_type": "cdi", "location": "Lyon 7e", "remote_policy": "hybrid",
                "salary": "38 à 42 k€"
            })
        );
        assert_eq!(read(offer), read(offer), "always the same answer");
    }

    #[test]
    fn plain_sentences_are_read_too() {
        assert_eq!(
            read(
                "Océane Logistique recrute un développeur backend Rust en CDI à Lyon, sans télétravail. 45 000 €."
            ),
            json!({
                "company": "Océane Logistique", "job_title": "Développeur backend Rust",
                "contract_type": "cdi", "location": "Lyon", "remote_policy": "onsite",
                "salary": "45 000 €"
            })
        );
        assert_eq!(
            read(
                "Nous cherchons une alternante. Chez Brume Studio, en alternance, formation à React.\nFull remote."
            ),
            json!({
                "company": "Brume Studio", "job_title": "Alternante",
                "contract_type": "apprenticeship", "location": null, "remote_policy": "remote",
                "salary": null
            })
        );
    }

    #[test]
    fn what_the_offer_does_not_say_stays_empty() {
        assert_eq!(
            read("Nous recherchons une personne motivée. Tickets restaurant de 9 €."),
            json!({
                "company": null, "job_title": "Personne motivée", "contract_type": null,
                "location": null, "remote_policy": null, "salary": null
            })
        );
        assert_eq!(
            contract("Stage de six mois, CDI possible"),
            Some("internship")
        );
    }
}
