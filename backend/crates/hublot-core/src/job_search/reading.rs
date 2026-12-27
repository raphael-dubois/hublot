//! Mise au propre d'une annonce : textes et salaire, tels que Hublot les montre.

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

/// Texte d'une ligne de notification : sans « (H/F) », et coupé entre deux mots.
pub fn headline(text: &str, max: usize) -> String {
    let words: Vec<&str> = text
        .split_whitespace()
        .filter(|word| !is_gender_mark(word))
        .collect();
    let whole = words.join(" ");
    let loose = |c: char| c.is_whitespace() || "-–|,/:".contains(c);
    let whole = whole.trim_end_matches(loose);
    let short = shorten(whole, max);
    if short.len() == whole.len() {
        return short;
    }
    let end = short.rfind(' ').unwrap_or(short.len());
    format!("{}…", short[..end].trim_end_matches(loose))
}

/// Vrai pour « (H/F) », « F/H », « (h/f/x) »…
fn is_gender_mark(word: &str) -> bool {
    let word = word.trim_matches(|c: char| !c.is_alphanumeric());
    word.contains('/')
        && word.split('/').all(|part| {
            matches!(
                part,
                "H" | "F" | "X" | "M" | "D" | "h" | "f" | "x" | "m" | "d"
            )
        })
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
    fn a_headline_is_short_and_neutral() {
        for (title, expected) in [
            ("Assistante de gestion (H/F)", "Assistante de gestion"),
            ("Comptable F/H - ", "Comptable"),
            ("Développeur (h/f/x) confirmé", "Développeur confirmé"),
            ("Technicien CVC/plomberie", "Technicien CVC/plomberie"),
            (
                "Responsable administratif et financier",
                "Responsable administratif…",
            ),
        ] {
            assert_eq!(headline(title, 28), expected);
        }
    }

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
