//! Le lieu cherché, écrit comme le service le connaît.
//!
//! Le service connaît les villes et les grandes agglomérations, avec leurs
//! traits d'union (« Aix-en-Provence »), mais ni les régions, ni les
//! arrondissements, ni les codes postaux.

use crate::domain::similar::plain_words;

/// Au-delà, la recherche ne vise plus un lieu.
const MAX_TOWNS: usize = 8;

/// Grandes villes de chaque région.
const REGIONS: &[(&[&str], &[&str])] = &[
    (
        &["auvergne rhone alpes", "rhone alpes"],
        &[
            "Lyon",
            "Grenoble",
            "Saint-Étienne",
            "Clermont-Ferrand",
            "Annecy",
            "Annemasse",
            "Chambéry",
            "Valence",
        ],
    ),
    (
        &["bourgogne franche comte", "bourgogne"],
        &["Dijon", "Besançon", "Belfort", "Montbéliard"],
    ),
    (
        &["bretagne"],
        &[
            "Rennes",
            "Brest",
            "Lorient",
            "Saint-Brieuc",
            "Quimper",
            "Vannes",
        ],
    ),
    (
        &["centre val de loire"],
        &["Orléans", "Tours", "Chartres", "Bourges", "Blois"],
    ),
    (&["corse"], &["Ajaccio", "Bastia"]),
    (
        &["grand est"],
        &[
            "Strasbourg",
            "Reims",
            "Metz",
            "Nancy",
            "Mulhouse",
            "Colmar",
            "Troyes",
            "Thionville",
        ],
    ),
    (
        &["hauts de france", "nord pas de calais"],
        &[
            "Lille",
            "Amiens",
            "Valenciennes",
            "Dunkerque",
            "Douai",
            "Arras",
            "Calais",
            "Creil",
        ],
    ),
    (
        &["ile de france", "idf", "region parisienne"],
        &["Paris", "Melun", "Meaux", "Mantes-la-Jolie"],
    ),
    (
        &["normandie"],
        &["Rouen", "Caen", "Le Havre", "Cherbourg", "Évreux"],
    ),
    (
        &["nouvelle aquitaine", "aquitaine"],
        &[
            "Bordeaux",
            "Limoges",
            "Poitiers",
            "La Rochelle",
            "Bayonne",
            "Pau",
            "Angoulême",
        ],
    ),
    (
        &["occitanie"],
        &["Toulouse", "Montpellier", "Nîmes", "Perpignan", "Béziers"],
    ),
    (
        &["pays de la loire"],
        &["Nantes", "Angers", "Le Mans", "Saint-Nazaire", "Laval"],
    ),
    (
        &["provence alpes cote d azur", "paca", "cote d azur"],
        &["Marseille", "Nice", "Toulon", "Aix-en-Provence", "Avignon"],
    ),
];

/// Départements d'outre-mer : le service les range avec les pays.
const OVERSEAS: &[(&str, &str, &str)] = &[
    ("la reunion", "re", "La Réunion"),
    ("reunion", "re", "La Réunion"),
    ("guadeloupe", "gp", "Guadeloupe"),
    ("martinique", "mq", "Martinique"),
    ("guyane", "gf", "Guyane"),
    ("mayotte", "yt", "Mayotte"),
];

/// Agglomérations dont le service écrit le nom autrement.
const RENAMED: &[(&str, &str)] = &[("dunkerque", "Dunkirk")];

/// Où chercher.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Place {
    towns: Vec<String>,
    /// Codes de pays, quand aucune ville n'est donnée.
    countries: Vec<&'static str>,
    remote: bool,
}

impl Place {
    /// Lit le lieu tel que la personne l'écrit : « 69003 Lyon », « Paris 11e »,
    /// « Rennes ou Brest », « Bretagne », « Télétravail ».
    pub fn new(text: Option<&str>) -> Self {
        let mut place = Self::default();
        let mut regions: Vec<&str> = Vec::new();
        for part in parts(text.unwrap_or_default()) {
            let plain = plain_words(&part);
            let words: Vec<&str> = plain.split(' ').collect();
            let region = REGIONS
                .iter()
                .find(|(names, _)| names.contains(&plain.as_str()));
            let overseas = OVERSEAS.iter().find(|(name, ..)| *name == plain);
            if let Some((_, towns)) = region {
                regions.extend(*towns);
            } else if let Some((_, code, _)) = overseas {
                place.countries.push(code);
            } else if ["teletravail", "remote", "distance"]
                .iter()
                .any(|w| words.contains(w))
            {
                place.remote = true;
            } else if !words.contains(&"france") {
                place.towns.push(town(&part));
            }
        }
        // « Lyon, Rhône-Alpes » : la ville est plus précise que sa région. « Nantes
        // ou télétravail » : le service ne sait pas chercher l'un ou l'autre.
        if place.towns.is_empty() && place.countries.is_empty() {
            place.towns = regions.into_iter().map(str::to_owned).collect();
        }
        place.towns.dedup();
        place.towns.truncate(MAX_TOWNS);
        if place.towns.is_empty() {
            if place.countries.is_empty() {
                place.countries.push("fr");
            }
        } else {
            place.countries.clear();
            place.remote = false;
        }
        place
    }

    /// Villes où chercher ; aucune pour un pays entier.
    pub fn towns(&self) -> &[String] {
        &self.towns
    }

    /// Paramètres de la demande. Ville et agglomération ensemble : la première
    /// trouve les petites communes, la seconde ajoute la banlieue.
    pub fn parameters(&self) -> Vec<(&'static str, String)> {
        let mut parameters = Vec::new();
        if self.towns.is_empty() {
            parameters.push(("countries", self.countries.join(",").to_uppercase()));
        } else {
            let metros: Vec<String> = self.towns.iter().map(|town| metro(town)).collect();
            parameters.push(("metros", metros.join(",")));
            parameters.push(("cities", self.towns.join(",")));
        }
        if self.remote {
            parameters.push(("work_mode", "remote".to_owned()));
        }
        parameters
    }

    /// Vrai si l'offre est en France. Une ville peut avoir une homonyme ailleurs :
    /// Valence est aussi en Espagne.
    pub fn accepts(countries: &[String]) -> bool {
        countries.is_empty()
            || countries
                .iter()
                .any(|code| code == "fr" || territory(code).is_some())
    }

    /// Lieu à afficher : la ville cherchée si l'offre la propose, sinon celle que
    /// l'annonce met en avant.
    pub fn label(&self, location: &str, cities: &[String], countries: &[String]) -> Option<String> {
        let named = location.split(',').next().unwrap_or_default().trim();
        let named = if named == "FR" { "France" } else { named };
        let same = |a: &str, b: &str| plain_words(a) == plain_words(b);
        let town = cities
            .iter()
            .find(|city| self.towns.iter().any(|town| same(town, city)))
            .or_else(|| cities.iter().find(|city| same(city, named)))
            .or_else(|| cities.first())
            .map_or(named, String::as_str);
        if town.is_empty() {
            return None;
        }
        let mut label = town.to_owned();
        match cities.len() {
            0 | 1 => {}
            2 => label.push_str(" et une autre ville"),
            n => label.push_str(&format!(" et {} autres villes", n - 1)),
        }
        let overseas = match countries {
            [code] => territory(code),
            _ => None,
        };
        if let Some(name) = overseas.filter(|name| !same(name, town)) {
            label.push_str(&format!(" ({name})"));
        }
        Some(label)
    }
}

/// Nom d'un département d'outre-mer, d'après son code.
fn territory(code: &str) -> Option<&'static str> {
    let found = OVERSEAS.iter().find(|(_, known, _)| *known == code);
    found.map(|(.., name)| *name)
}

/// Lieux séparés par une virgule, une barre, « ou » ou « et ».
fn parts(text: &str) -> Vec<String> {
    let mut parts = Vec::new();
    // Ce qui est entre parenthèses précise le lieu : « Paris (75) ».
    let outside: String = text
        .split('(')
        .enumerate()
        .map(|(i, piece)| match i {
            0 => piece,
            _ => piece.split_once(')').map_or("", |(_, after)| after),
        })
        .collect();
    for piece in outside.split([',', ';', '/', '|', '&', '+', '\n']) {
        let mut words = Vec::new();
        for word in piece.split_whitespace() {
            if matches!(word.to_lowercase().as_str(), "ou" | "et" | "-") {
                parts.push(words.join(" "));
                words.clear();
            } else {
                words.push(word);
            }
        }
        parts.push(words.join(" "));
    }
    parts.retain(|part| part.chars().any(char::is_alphabetic));
    parts
}

/// Nom d'une ville : sans code postal ni arrondissement, avec ses traits
/// d'union. « la roche sur yon » donne « la roche-sur-yon ».
fn town(part: &str) -> String {
    let words: Vec<String> = part
        .split_whitespace()
        .filter(|word| !word.chars().any(|c| c.is_ascii_digit()))
        .filter(|word| {
            let word = word.to_lowercase();
            !matches!(word.as_str(), "arrondissement" | "cedex")
        })
        .map(|word| {
            let lower = word.to_lowercase();
            for (short, long) in [("st", "Saint"), ("ste", "Sainte")] {
                if lower == short {
                    return long.to_owned();
                }
                if let Some(rest) = lower.strip_prefix(&format!("{short}-")) {
                    return format!("{long}-{rest}");
                }
            }
            word.to_owned()
        })
        .collect();
    match words.split_first() {
        Some((article, rest))
            if !rest.is_empty()
                && matches!(article.to_lowercase().as_str(), "le" | "la" | "les") =>
        {
            format!("{article} {}", rest.join("-"))
        }
        _ => words.join("-"),
    }
}

/// Nom de l'agglomération, tel que le service l'écrit : « Lyon (FR) ».
fn metro(town: &str) -> String {
    let plain = plain_words(town);
    let renamed = RENAMED.iter().find(|(name, _)| *name == plain);
    format!("{} (FR)", renamed.map_or(town, |(_, name)| name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn towns(text: &str) -> Vec<String> {
        Place::new(Some(text)).towns
    }

    fn list(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| (*v).to_owned()).collect()
    }

    #[test]
    fn a_town_is_written_as_the_service_knows_it() {
        for (typed, expected) in [
            ("Lyon", "Lyon"),
            ("  69003 Lyon ", "Lyon"),
            ("Paris 11e", "Paris"),
            ("Lyon 3ème arrondissement", "Lyon"),
            ("Paris (75)", "Paris"),
            ("Lyon, Auvergne-Rhône-Alpes, France", "Lyon"),
            ("Aix en Provence", "Aix-en-Provence"),
            ("la roche sur yon", "la roche-sur-yon"),
            ("Le Havre", "Le Havre"),
            ("St Etienne", "Saint-Etienne"),
            ("st-denis", "Saint-denis"),
        ] {
            assert_eq!(towns(typed), [expected], "{typed}");
        }
        assert_eq!(towns("Rennes ou Brest"), ["Rennes", "Brest"]);
        assert_eq!(towns("Lyon / Grenoble"), ["Lyon", "Grenoble"]);
    }

    #[test]
    fn a_region_becomes_its_main_towns() {
        assert_eq!(towns("Bretagne").len(), 6);
        assert_eq!(towns("Provence-Alpes-Côte d'Azur")[0], "Marseille");
        assert_eq!(towns("Île-de-France")[0], "Paris");
        // La ville est plus précise que sa région.
        assert_eq!(towns("Brest, Bretagne"), ["Brest"]);
    }

    #[test]
    fn the_request_carries_the_place() {
        let ask = |text: Option<&str>| Place::new(text).parameters();
        let pair = |name, value: &str| (name, value.to_owned());
        assert_eq!(
            ask(Some("Dunkerque")),
            [pair("metros", "Dunkirk (FR)"), pair("cities", "Dunkerque")]
        );
        for whole in [
            None,
            Some("France"),
            Some("Toute la France"),
            Some("75011"),
            Some("???"),
        ] {
            assert_eq!(ask(whole), [pair("countries", "FR")], "{whole:?}");
        }
        assert_eq!(ask(Some("La Réunion")), [pair("countries", "RE")]);
        assert_eq!(
            ask(Some("100 % télétravail")),
            [pair("countries", "FR"), pair("work_mode", "remote")]
        );
        assert_eq!(ask(Some("Nantes ou télétravail")).len(), 2);
        // Une virgule sépare deux valeurs chez le service.
        assert_eq!(
            ask(Some("Lyon, Grenoble"))[1],
            pair("cities", "Lyon,Grenoble")
        );
    }

    #[test]
    fn only_offers_in_france_are_kept() {
        assert!(Place::accepts(&list(&["fr"])));
        assert!(Place::accepts(&list(&["be", "fr"])));
        assert!(Place::accepts(&list(&["re"])));
        assert!(Place::accepts(&[]));
        assert!(!Place::accepts(&list(&["es"])));
    }

    #[test]
    fn the_place_shown_is_the_one_searched() {
        let lyon = Place::new(Some("lyon"));
        let fr = list(&["fr"]);
        let label = |location: &str, cities: &[&str], countries: &[String]| {
            lyon.label(location, &list(cities), countries)
        };
        assert_eq!(
            label("Villeurbanne, France", &["Villeurbanne"], &fr).as_deref(),
            Some("Villeurbanne")
        );
        assert_eq!(
            label("Metz, Grand Est", &["Angers", "Lyon", "Metz"], &fr).as_deref(),
            Some("Lyon et 2 autres villes")
        );
        assert_eq!(
            label("Metz, Grand Est", &["Angers", "Metz"], &fr).as_deref(),
            Some("Metz et une autre ville")
        );
        assert_eq!(label("France", &[], &fr).as_deref(), Some("France"));
        assert_eq!(label("FR", &[], &fr).as_deref(), Some("France"));
        assert_eq!(label("", &[], &fr), None);
        assert_eq!(
            label("Saint-Denis, La Réunion", &["Saint-Denis"], &list(&["re"])).as_deref(),
            Some("Saint-Denis (La Réunion)")
        );
        assert_eq!(
            label("La Réunion", &[], &list(&["re"])).as_deref(),
            Some("La Réunion")
        );
    }
}
