//! Mise au propre d'une annonce : textes, site et salaire, tels que Hublot les
//! montre.

use crate::domain::enums::ApplicationSource;

/// Coupe un texte à `max` caractères, sans jamais couper une lettre en deux.
pub fn shorten(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => text[..end].trim_end().to_owned(),
        None => text.to_owned(),
    }
}

/// Texte sur une seule ligne : intitulé, entreprise.
pub fn line(text: &str, max: usize) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    shorten(&words.join(" "), max)
}

/// Intitulé, sans le symbole qui le décore : « 🚀 Comptable » donne « Comptable ».
pub fn title(text: &str, max: usize) -> String {
    let decoration = |c: char| !c.is_alphanumeric() && !"([«\"'.".contains(c);
    line(text.trim_start_matches(decoration), max)
}

/// Nom de l'entreprise. Certains sites donnent celui de sa page : « mazars »,
/// « fr/groupe-douaud ». Il est alors écrit comme un nom.
pub fn company(text: &str, max: usize) -> String {
    let name = line(text, max);
    // La langue de la page précède parfois le nom : « fr/ », « fr-fr/ ».
    let name = match name.split_once('/') {
        Some((language, page))
            if matches!(language.len(), 2 | 5)
                && language.chars().all(|c| c.is_ascii_lowercase() || c == '-') =>
        {
            page.to_owned()
        }
        _ => name,
    };
    if name.contains(' ') || name.chars().any(char::is_uppercase) {
        return name;
    }
    let words: Vec<String> = name.split('-').map(capitalized).collect();
    words.join(" ").trim().to_owned()
}

/// Le même mot, avec une majuscule.
pub fn capitalized(word: &str) -> String {
    let mut letters = word.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => String::new(),
    }
}

/// Texte de l'annonce, sans les signes de mise en forme du service : étoiles
/// autour des mots, lignes de tirets autour des titres. Les listes gardent leur
/// tiret, et les paragraphes une ligne vide.
pub fn body(text: &str, max: usize) -> String {
    let mut clean = String::with_capacity(text.len());
    let mut gap = false;
    for raw in text.lines() {
        let raw = raw.trim();
        let item = ["* ", "- ", "• ", "· ", "– ", "▪ ", "‣ "]
            .iter()
            .find_map(|mark| raw.strip_prefix(mark));
        let words: Vec<&str> = item.unwrap_or(raw).split_whitespace().collect();
        let line = words.join(" ").replace('*', "").replace(" ,", ",");
        let line = line.trim();
        // Une ligne de tirets ou une puce seule ne dit rien.
        if !line.chars().any(char::is_alphanumeric) {
            gap = true;
            continue;
        }
        if !clean.is_empty() {
            clean.push_str(if gap { "\n\n" } else { "\n" });
        }
        gap = false;
        if item.is_some() {
            clean.push_str("- ");
        }
        clean.push_str(line);
    }
    shorten(&clean, max)
}

/// Sites que le service parcourt : leur nom, tel qu'on l'écrit, et la source de
/// la candidature qui en vient.
const SITES: &[(&str, &str, ApplicationSource)] = &[
    ("linkedin", "LinkedIn", ApplicationSource::Linkedin),
    ("indeed", "Indeed", ApplicationSource::Indeed),
    (
        "wttj",
        "Welcome to the Jungle",
        ApplicationSource::WelcomeToTheJungle,
    ),
    ("hellowork", "HelloWork", ApplicationSource::Other),
    ("cadremploi", "Cadremploi", ApplicationSource::Other),
    ("apec", "Apec", ApplicationSource::Other),
    ("eures", "EURES", ApplicationSource::Other),
    ("freework", "Free-Work", ApplicationSource::Other),
    ("jobteaser", "JobTeaser", ApplicationSource::Other),
    (
        "servicepublic",
        "Choisir le service public",
        ApplicationSource::Other,
    ),
    (
        "efinancialcareers",
        "eFinancialCareers",
        ApplicationSource::Other,
    ),
    ("taleez", EMPLOYER, ApplicationSource::CompanySite),
    ("adzuna", "Adzuna", ApplicationSource::Other),
    ("whatjobs", "WhatJobs", ApplicationSource::Other),
    ("whatjobs-fr", "WhatJobs", ApplicationSource::Other),
    ("jobgether", "Jobgether", ApplicationSource::Other),
];

/// Site propre à l'employeur, ou l'outil de recrutement qu'il utilise.
const EMPLOYER: &str = "Site de l'employeur";

/// Sites qui recopient les annonces des autres : le lien direct est meilleur.
const COPIES: &[&str] = &["Adzuna", "WhatJobs", "Jobgether", "EURES"];

/// Site où l'annonce a été vue.
pub fn site(source: &str, kind: &str) -> (String, ApplicationSource) {
    if let Some((_, name, known)) = SITES.iter().find(|(id, ..)| *id == source) {
        return ((*name).to_owned(), *known);
    }
    if matches!(kind, "ats" | "company") {
        return (EMPLOYER.to_owned(), ApplicationSource::CompanySite);
    }
    // Un site inconnu garde le nom que le service lui donne : « jobroom » donne
    // « Jobroom ».
    let name = match source.trim() {
        "" => "Autre site".to_owned(),
        known => line(&capitalized(known), 60),
    };
    (name, ApplicationSource::Other)
}

pub fn copies_other_sites(site: &str) -> bool {
    COPIES.contains(&site)
}

/// Salaire, lu par le service dans le texte de l'annonce.
#[derive(Debug, Default, Clone, Copy)]
pub struct Salary<'a> {
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub currency: &'a str,
    pub period: &'a str,
}

impl Salary<'_> {
    /// « 27 000 à 33 000 € par an ». `None` pour un montant invraisemblable : la
    /// lecture automatique se trompe parfois d'unité.
    pub fn label(self) -> Option<String> {
        let (likely, period) = match self.period {
            "year" => (8_000.0..=500_000.0, "par an"),
            "month" => (300.0..=40_000.0, "par mois"),
            "day" => (50.0..=5_000.0, "par jour"),
            "hour" => (5.0..=500.0, "de l'heure"),
            _ => return None,
        };
        let kept = |amount: Option<f64>| amount.filter(|value| likely.contains(value));
        let bounds = (kept(self.min), kept(self.max));
        if self.currency != "EUR" {
            return None;
        }
        Some(match bounds {
            (Some(min), Some(max)) if min < max => {
                format!("{} à {} € {period}", amount(min), amount(max))
            }
            (Some(same), _) if self.max.is_none() => {
                format!("À partir de {} € {period}", amount(same))
            }
            (None, Some(max)) => format!("Jusqu'à {} € {period}", amount(max)),
            (Some(same), Some(_)) => format!("{} € {period}", amount(same)),
            _ => return None,
        })
    }
}

/// Montant écrit à la française : « 27 000 », « 12,5 ».
fn amount(value: f64) -> String {
    let cents = (value * 100.0).round() as i64;
    let digits = (cents / 100).to_string();
    let mut written = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            written.push('\u{202F}');
        }
        written.push(digit);
    }
    if cents % 100 != 0 {
        let decimals = format!(",{:02}", cents % 100);
        written.push_str(decimals.trim_end_matches('0'));
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_is_cut_between_two_letters() {
        assert_eq!(shorten("éàü", 2), "éà");
        assert_eq!(shorten("éàü", 3), "éàü");
        assert_eq!(line("  Chef\n de   projet ", 200), "Chef de projet");
        assert_eq!(title("🚀 - Comptable !", 200), "Comptable !");
        assert_eq!(title(".NET", 200), ".NET");
    }

    #[test]
    fn a_company_is_written_as_a_name() {
        for (given, shown) in [
            ("OVHcloud", "OVHcloud"),
            ("  Banque   de France ", "Banque de France"),
            ("mazars", "Mazars"),
            ("fr/groupe-douaud", "Groupe Douaud"),
            ("fr-fr/placidom-reunion", "Placidom Reunion"),
            ("fr/venetis ", "Venetis"),
            ("la maison bleue", "la maison bleue"),
            ("EDF/GDF", "EDF/GDF"),
        ] {
            assert_eq!(company(given, 200), shown);
        }
    }

    #[test]
    fn the_layout_marks_of_the_service_disappear() {
        let text = "----------\nLes missions\n----------\n\n*Au sein du *pôle Transport* , vous :*\n\
                    * Concevoir  l'API\n• Tester .NET\n*\n\n\n\nBonne route !  \n***\n";
        assert_eq!(
            body(text, 1_000),
            "Les missions\n\nAu sein du pôle Transport, vous :\n- Concevoir l'API\n- Tester .NET\n\n\
             Bonne route !"
        );
        assert_eq!(body("  \n---\n", 1_000), "");
    }

    #[test]
    fn a_site_is_shown_by_its_name() {
        let name = |source, kind| site(source, kind).0;
        assert_eq!(name("wttj", "aggregator"), "Welcome to the Jungle");
        assert_eq!(name("greenhouse", "ats"), "Site de l'employeur");
        assert_eq!(name("jobroom", "aggregator"), "Jobroom");
        assert_eq!(name("", "aggregator"), "Autre site");
        assert_eq!(
            site("linkedin", "aggregator").1,
            ApplicationSource::Linkedin
        );
        assert_eq!(site("workday", "ats").1, ApplicationSource::CompanySite);
        assert!(copies_other_sites("WhatJobs") && !copies_other_sites("LinkedIn"));
    }

    #[test]
    fn a_salary_reads_in_french() {
        let salary = |min, max, period| {
            Salary {
                min,
                max,
                currency: "EUR",
                period,
            }
            .label()
            .map(|label| label.replace('\u{202F}', " "))
        };
        for (min, max, period, expected) in [
            (
                Some(27_000.0),
                Some(33_000.0),
                "year",
                Some("27 000 à 33 000 € par an"),
            ),
            (
                Some(2_094.0),
                Some(2_094.0),
                "month",
                Some("2 094 € par mois"),
            ),
            (
                Some(12.5),
                None,
                "hour",
                Some("À partir de 12,5 € de l'heure"),
            ),
            (None, Some(450.0), "day", Some("Jusqu'à 450 € par jour")),
            // « 35 » par an : des milliers d'euros, sans doute, mais rien ne le dit.
            (Some(35.0), Some(45.0), "year", None),
            (
                Some(35.0),
                Some(45_000.0),
                "year",
                Some("Jusqu'à 45 000 € par an"),
            ),
            (None, None, "year", None),
            (Some(2_000.0), None, "", None),
        ] {
            assert_eq!(salary(min, max, period).as_deref(), expected);
        }
        let dollars = Salary {
            min: Some(50_000.0),
            max: None,
            currency: "USD",
            period: "year",
        };
        assert_eq!(dollars.label(), None);
    }
}
