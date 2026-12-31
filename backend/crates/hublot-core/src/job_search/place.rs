//! Le lieu cherché, écrit comme le service le connaît, et celui de chaque offre.
//!
//! Le service connaît les villes et les grandes agglomérations, avec leurs
//! traits d'union (« Aix-en-Provence »), mais ni les distances, ni les régions,
//! ni les arrondissements, ni les codes postaux. Autour d'une commune, Hublot lui
//! demande toutes celles du rayon, puis vérifie lui-même chaque offre.

use crate::domain::job_search::{DEFAULT_RADIUS_KM, JobCriteria};
use crate::domain::similar::plain_words;
use crate::job_search::towns::{self, Town, Whereabouts};

/// Au-delà, la recherche ne vise plus un lieu.
const MAX_TOWNS: usize = 8;
/// Place des noms de communes dans l'adresse de la demande, une fois encodés. Le
/// service refuse une adresse trop longue : 8 800 caractères passent, 21 900 non.
const MAX_NAMES: usize = 4_300;
/// Agglomérations ajoutées quand toutes les communes n'ont pas tenu.
const MAX_METROS: usize = 5;
/// Pays dont une ville porte le nom d'une commune française : pour le service, Cassel est
/// aussi Kassel, La Haye est aux Pays-Bas et Revel est l'ancien nom de Tallinn. Autour
/// d'une grande ville, le tiers des annonces venait d'Estonie. Ces dix pays font 94 % de
/// ces erreurs ; [`Named::accepts`] retire les autres.
const NAMESAKES: &str = "CA,DE,ES,EE,GB,IE,IL,NL,SE,US";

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
#[derive(Debug)]
pub enum Place {
    /// Autour d'une commune.
    Around(Area),
    /// Un texte libre, ou toute la France.
    Named(Named),
}

/// Lieu d'une offre, prêt à afficher.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Spot {
    pub label: Option<String>,
    pub distance_km: Option<i32>,
}

impl Place {
    pub fn new(criteria: &JobCriteria) -> Self {
        match criteria.town_code.as_deref().and_then(towns::find) {
            Some(center) => Self::Around(Area {
                center,
                radius_km: criteria.radius_km.unwrap_or(DEFAULT_RADIUS_KM),
            }),
            None => Self::Named(Named::new(criteria.place.as_deref())),
        }
    }

    /// Paramètres de la demande.
    pub fn parameters(&self) -> Vec<(&'static str, String)> {
        match self {
            Self::Around(area) => area.parameters(),
            Self::Named(named) => named.parameters(),
        }
    }

    /// Lieu d'une offre qui cite ces villes. `None` si elle est hors de France, trop
    /// loin, ou si rien ne dit où est le poste.
    pub fn spot(&self, cities: &[String], found: Whereabouts) -> Option<Spot> {
        if !Named::accepts(found.countries) {
            return None;
        }
        match self {
            Self::Around(area) => area.spot(cities, found),
            Self::Named(named) => Some(Spot {
                label: named.label(found.location, cities, found.countries),
                distance_km: None,
            }),
        }
    }
}

/// Une commune, et une distance autour d'elle.
#[derive(Debug)]
pub struct Area {
    pub center: &'static Town,
    pub radius_km: i32,
}

impl Area {
    /// Les communes du rayon, les plus peuplées d'abord, tant qu'elles tiennent. La
    /// commune cherchée y est toujours, même petite.
    fn parameters(&self) -> Vec<(&'static str, String)> {
        let center = self.center.city();
        let around = towns::around(center, self.radius_km);
        let others = around.iter().filter(|town| town.code != center.code);
        let all: Vec<&str> = std::iter::once(&center)
            .chain(others)
            .flat_map(|t| t.names())
            .collect();
        let mut room = MAX_NAMES;
        let asked: Vec<&str> = all
            .iter()
            .copied()
            .take_while(|name| {
                let size = length_in_address(name);
                let fits = size <= room;
                room = room.saturating_sub(size);
                fits
            })
            .collect();
        let mut parameters = vec![
            ("cities", asked.join(",")),
            ("countries_exclude", NAMESAKES.to_owned()),
        ];
        if asked.len() < all.len() {
            // Les agglomérations des plus grandes villes couvrent la banlieue oubliée. Le
            // service ignore celles qu'il ne connaît pas.
            let largest = around.iter().take(MAX_METROS);
            let metros: Vec<String> = largest.map(|town| metro(town.name)).collect();
            parameters.push(("metros", metros.join(",")));
        }
        parameters
    }

    /// La commune de l'offre la plus proche, si elle est dans le rayon. Un télétravail
    /// complet suit la même règle : « télétravail », à la place du lieu, les trouve tous.
    fn spot(&self, cities: &[String], found: Whereabouts) -> Option<Spot> {
        // Un texte ne situe que le poste d'une annonce qui n'a qu'une ville.
        let found = Whereabouts {
            text: if cities.len() == 1 { found.text } else { "" },
            ..found
        };
        let first = found.location.split(',').next();
        let (distance_km, town) = cities
            .iter()
            .map(String::as_str)
            .chain(first)
            .filter_map(|city| towns::of_offer(city, found))
            .filter_map(|town| Some((towns::is_within(self.center, town, self.radius_km)?, town)))
            .min_by_key(|(distance, _)| *distance)?;
        Some(Spot {
            label: Some(with_others(town.city().name, cities.len())),
            distance_km: Some(distance_km),
        })
    }
}

/// Longueur d'un nom et de sa virgule dans une adresse : une lettre accentuée y prend six
/// caractères.
fn length_in_address(name: &str) -> usize {
    let size = |c: u8| {
        if c.is_ascii_alphanumeric() || b" -".contains(&c) {
            1
        } else {
            3
        }
    };
    name.bytes().map(size).sum::<usize>() + 3
}

/// « Voiron et 3 autres villes ».
fn with_others(town: &str, cities: usize) -> String {
    match cities {
        0 | 1 => town.to_owned(),
        2 => format!("{town} et une autre ville"),
        n => format!("{town} et {} autres villes", n - 1),
    }
}

/// Ce qu'une partie du lieu désigne.
enum Part {
    /// Une région : ses grandes villes.
    Region(&'static [&'static str]),
    /// Un département d'outre-mer : son code de pays.
    Overseas(&'static str),
    Remote,
    France,
    Town,
}

impl Part {
    fn read(part: &str) -> Self {
        let plain = plain_words(part);
        let words: Vec<&str> = plain.split(' ').collect();
        let has = |known: &[&str]| known.iter().any(|word| words.contains(word));
        if let Some((_, towns)) = region(&plain) {
            Self::Region(towns)
        } else if let Some((_, code, _)) = OVERSEAS.iter().find(|(name, ..)| *name == plain) {
            Self::Overseas(code)
        } else if has(&["teletravail", "remote", "distance"]) {
            Self::Remote
        } else if has(&["france"]) {
            Self::France
        } else {
            Self::Town
        }
    }
}

/// La ville que ce texte nomme, s'il n'en nomme qu'une : « Lyon, Rhône-Alpes » donne
/// « Lyon », et « Valence (82) », « 82 Valence ». `None` pour une région, plusieurs
/// villes ou du télétravail.
pub fn only_town(text: &str) -> Option<String> {
    let mut parts = parts(text);
    if parts
        .iter()
        .any(|part| matches!(Part::read(part), Part::Remote))
    {
        return None;
    }
    parts.retain(|part| matches!(Part::read(part), Part::Town));
    // « Grenoble, Isère » : le département précise la ville.
    if parts.len() > 1 {
        parts.retain(|part| !towns::is_department(part));
    }
    let [town] = &parts[..] else { return None };
    let precision = text
        .split_once('(')
        .and_then(|(_, rest)| rest.split_once(')'));
    let number = precision
        .map(|(inside, _)| inside.trim())
        .unwrap_or_default();
    let is_number = !number.is_empty() && number.bytes().all(|c| c.is_ascii_digit());
    Some(if is_number {
        format!("{number} {town}")
    } else {
        town.clone()
    })
}

/// Un texte libre : une région, plusieurs villes, « télétravail », ou toute la France.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Named {
    towns: Vec<String>,
    /// Codes de pays, quand aucune ville n'est donnée.
    countries: Vec<&'static str>,
    remote: bool,
}

impl Named {
    /// Lit le lieu tel que la personne l'écrit : « Rennes ou Brest », « Bretagne »,
    /// « Télétravail ».
    pub fn new(text: Option<&str>) -> Self {
        let mut place = Self::default();
        let mut regions: Vec<&str> = Vec::new();
        for part in parts(text.unwrap_or_default()) {
            match Part::read(&part) {
                Part::Region(towns) => regions.extend(towns),
                Part::Overseas(code) => place.countries.push(code),
                Part::Remote => place.remote = true,
                Part::France => {}
                Part::Town if part.chars().any(char::is_alphabetic) => {
                    place.towns.push(town(&part));
                }
                // Un code postal inconnu.
                Part::Town => {}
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

    /// Codes de pays où chercher, quand aucune ville n'est donnée.
    pub fn countries(&self) -> &[&'static str] {
        &self.countries
    }

    /// Vrai si la personne ne cherche que du télétravail.
    pub fn is_remote(&self) -> bool {
        self.remote
    }

    /// Ville et agglomération ensemble : la première trouve les petites communes, la
    /// seconde ajoute la banlieue.
    fn parameters(&self) -> Vec<(&'static str, String)> {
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
    fn accepts(countries: &[String]) -> bool {
        countries.is_empty()
            || countries
                .iter()
                .any(|code| code == "fr" || territory(code).is_some())
    }

    /// Lieu à afficher : la ville cherchée si l'offre la propose, sinon celle que
    /// l'annonce met en avant.
    fn label(&self, location: &str, cities: &[String], countries: &[String]) -> Option<String> {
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
        let mut label = with_others(town, cities.len());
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

/// Lieu lu sans rien deviner.
#[derive(Debug, PartialEq, Eq)]
pub enum Clear {
    /// Une commune, et une seule : la distance se compte autour d'elle.
    Town(&'static str),
    /// Une région, plusieurs villes, « télétravail » ou toute la France : pas de distance.
    Wide,
}

/// Lieu qui demande une précision.
#[derive(Debug, PartialEq, Eq)]
pub enum Unclear {
    /// Aucune commune ne porte ce nom.
    Unknown(String),
    /// Plusieurs communes le portent : les voici, avec leur code postal.
    Several(String, Vec<String>),
    /// Un département, que le service ne sait pas chercher en entier. Une commune porte
    /// parfois le même nom.
    Department(String),
    /// Une ville ou du télétravail : le service ne sait pas chercher les deux ensemble.
    TownOrRemote,
}

/// Lit un lieu sans rien deviner. Pendant la frappe, la personne choisit dans une liste et
/// voit ce que Hublot a compris ; un agent, non : un homonyme ou un nom inconnu lui est
/// signalé, au lieu de prendre la commune la plus peuplée ou de chercher un texte libre.
pub fn read_clearly(text: &str) -> Result<Clear, Unclear> {
    let all = parts(text);
    let towns: Vec<&String> = all
        .iter()
        .filter(|part| matches!(Part::read(part), Part::Town))
        .collect();
    if all.is_empty() {
        return Err(Unclear::Unknown(text.trim().to_owned()));
    }
    if towns.is_empty() {
        return Ok(Clear::Wide);
    }
    if all
        .iter()
        .any(|part| matches!(Part::read(part), Part::Remote))
    {
        return Err(Unclear::TownOrRemote);
    }
    let found = match towns[..] {
        [town] => one_town(&only_town(text).unwrap_or_else(|| town.clone()), &all)?,
        [town, department] if is_in(town, department) => one_town(town, &all)?,
        // « Rennes ou Brest » : chacune doit être reconnue.
        _ => {
            for town in towns {
                one_town(town, &[])?;
            }
            return Ok(Clear::Wide);
        }
    };
    Ok(Clear::Town(found.code))
}

/// La commune que ce nom désigne, départagée par le département ou la région que donne le
/// reste du lieu (`parts`).
fn one_town(name: &str, parts: &[String]) -> Result<&'static Town, Unclear> {
    let mut found = towns::namesakes(name);
    let mut precise = name.chars().any(|c| c.is_ascii_digit());
    for part in parts.iter().filter(|part| !name.contains(part.as_str())) {
        let plain = plain_words(part);
        if towns::is_department(part) {
            found.retain(|town| plain_words(town.department.name) == plain);
            precise = true;
        } else if let Some((names, _)) = region(&plain) {
            found.retain(|town| names.contains(&plain_words(town.department.region).as_str()));
            precise = true;
        }
    }
    let named_like_a_department = !precise && towns::is_department(name);
    match found[..] {
        // Paris est la commune et le département ; Vienne est en Isère, loin de la Vienne.
        [town] if named_like_a_department && !same_name(town.department.name, name) => {
            Err(Unclear::Department(name.to_owned()))
        }
        [town] => Ok(town),
        [] if named_like_a_department => Err(Unclear::Department(name.to_owned())),
        [] => Err(Unclear::Unknown(name.to_owned())),
        _ => Err(Unclear::Several(
            name.to_owned(),
            found.iter().map(|town| town.with_postal_code()).collect(),
        )),
    }
}

/// Vrai si une commune de ce nom est dans ce département : « Vienne, Isère ».
fn is_in(town: &str, department: &str) -> bool {
    towns::namesakes(town)
        .iter()
        .any(|town| same_name(town.department.name, department))
}

fn same_name(a: &str, b: &str) -> bool {
    plain_words(a) == plain_words(b)
}

/// Noms d'une région, et ses grandes villes.
fn region(plain: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    REGIONS
        .iter()
        .find(|(names, _)| names.contains(&plain))
        .copied()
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
    parts.retain(|part| part.chars().any(char::is_alphanumeric));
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
        Named::new(Some(text)).towns
    }

    fn around(code: &str, radius_km: i32) -> Area {
        let center = towns::find(code).unwrap();
        Area { center, radius_km }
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
    fn a_place_is_never_guessed() {
        let town = |text: &str| match read_clearly(text) {
            Ok(Clear::Town(code)) => towns::find(code).unwrap().with_postal_code(),
            other => panic!("{text}: {other:?}"),
        };
        for (text, expected) in [
            ("Grenoble", "38000 Grenoble"),
            ("grenoble (38)", "38000 Grenoble"),
            ("Meylan", "38240 Meylan"),
            ("Paris", "75001 Paris"),
            ("69003 Lyon", "69003 Lyon 3e"),
            ("Valence (26)", "26000 Valence"),
            ("26000 Valence", "26000 Valence"),
            ("Valence, Drôme", "26000 Valence"),
            ("Valence, Tarn-et-Garonne", "82400 Valence"),
            ("Vienne, Isère", "38200 Vienne"),
            ("38200 Vienne", "38200 Vienne"),
            ("Marseille, PACA", "13001 Marseille"),
            ("Lyon, Auvergne-Rhône-Alpes, France", "69001 Lyon"),
        ] {
            assert_eq!(town(text), expected, "{text}");
        }
        for wide in [
            "Bretagne",
            "Télétravail",
            "France",
            "La Réunion",
            "Rennes ou Brest",
            "Rennes, Paris",
        ] {
            assert_eq!(read_clearly(wide), Ok(Clear::Wide), "{wide}");
        }

        match read_clearly("Saint-Denis") {
            Err(Unclear::Several(_, towns)) => {
                assert_eq!(towns[..2], ["97400 Saint-Denis", "93200 Saint-Denis"]);
            }
            other => panic!("{other:?}"),
        }
        assert!(matches!(
            read_clearly("Saint-Denis ou Brest"),
            Err(Unclear::Several(..))
        ));
        for unknown in ["Nulle-Part", "Gren", "99999", "???", "Grenoble, Bretagne"] {
            let read = read_clearly(unknown);
            assert!(matches!(read, Err(Unclear::Unknown(_))), "{read:?}");
        }
        // Un département, même quand une commune d'ailleurs porte son nom.
        for department in ["Isère", "Vienne", "Landes"] {
            let read = read_clearly(department);
            assert!(matches!(read, Err(Unclear::Department(_))), "{read:?}");
        }
        assert_eq!(
            read_clearly("Nantes ou télétravail"),
            Err(Unclear::TownOrRemote)
        );
    }

    #[test]
    fn the_request_carries_the_place() {
        let ask = |text: Option<&str>| Named::new(text).parameters();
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
        assert!(Named::accepts(&list(&["fr"])));
        assert!(Named::accepts(&list(&["be", "fr"])));
        assert!(Named::accepts(&list(&["re"])));
        assert!(Named::accepts(&[]));
        assert!(!Named::accepts(&list(&["es"])));
    }

    #[test]
    fn the_place_shown_is_the_one_searched() {
        let lyon = Named::new(Some("lyon"));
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

    #[test]
    fn the_only_town_of_a_text_is_kept_with_its_precision() {
        for (text, expected) in [
            ("Lyon, Auvergne-Rhône-Alpes, France", Some("Lyon")),
            ("Grenoble, Isère", Some("Grenoble")),
            ("Valence (82)", Some("82 Valence")),
            ("Paris (centre)", Some("Paris")),
            ("38000", Some("38000")),
            ("Isère", Some("Isère")),
            ("Rennes ou Brest", None),
            ("Nantes ou télétravail", None),
            ("Bretagne", None),
            ("", None),
        ] {
            assert_eq!(only_town(text).as_deref(), expected, "{text}");
        }
    }

    #[test]
    fn every_town_of_the_area_is_asked_within_the_length_allowed() {
        let ask = |area: Area| -> Vec<(&'static str, String)> { area.parameters() };
        // La commune seulement.
        assert_eq!(
            ask(around("38185", 0)),
            [
                ("cities", "Grenoble".to_owned()),
                ("countries_exclude", NAMESAKES.to_owned())
            ]
        );
        // Un arrondissement cherche dans sa ville, que le service connaît.
        assert_eq!(ask(around("75111", 0))[0].1, "Paris");
        // Un village passe avant les villes voisines.
        let village = ask(around("38126", 20));
        assert!(village[0].1.starts_with("Corenc,Grenoble,"), "{village:?}");
        assert_eq!(village.len(), 2, "the whole list fits");

        let large = ask(around("75056", 50));
        assert_eq!(large[2].0, "metros");
        assert!(large[2].1.starts_with("Paris (FR),"), "{}", large[2].1);
        let towns: Vec<&str> = large[0].1.split(',').collect();
        assert!(
            towns.len() > 200 && towns.contains(&"Évry"),
            "also under its former name"
        );
        let length: usize = towns.iter().map(|town| length_in_address(town)).sum();
        assert!(length <= MAX_NAMES);
        assert_eq!(length_in_address("Évry"), 12, "%C3%89vry%2C");
    }

    #[test]
    fn an_offer_is_shown_at_its_nearest_town_or_left_out() {
        let near = |area: &Area, cities: &[&str], location: &str| {
            let (cities, countries) = (list(cities), list(&["fr"]));
            let found = Whereabouts {
                location,
                countries: &countries,
                text: "",
            };
            let spot = area.spot(&cities, found)?;
            Some((spot.label.unwrap(), spot.distance_km.unwrap()))
        };
        let grenoble = around("38185", 30);
        let at = |label: &str, distance| Some((label.to_owned(), distance));
        assert_eq!(
            near(&grenoble, &["Grenoble"], "Grenoble, FR"),
            at("Grenoble", 0)
        );
        assert_eq!(
            near(&grenoble, &["Lyon", "Voiron", "Metz", "Nice"], "Metz"),
            at("Voiron et 3 autres villes", 24)
        );
        assert_eq!(near(&grenoble, &["Lyon"], "Lyon"), None, "too far");
        assert_eq!(
            near(&grenoble, &["La Zone"], "France"),
            None,
            "nothing says where"
        );
        // Le service n'a pas reconnu la ville que l'annonce met en avant.
        assert_eq!(near(&grenoble, &[], "Meylan, Rhône-Alpes"), at("Meylan", 7));
        // Bassens est aussi en Gironde.
        let chambery = around("73065", 10);
        assert_eq!(
            near(&chambery, &["Bassens"], "Bassens, Savoie"),
            at("Bassens", 3)
        );
        assert_eq!(
            near(&chambery, &["Bassens"], "Bassens, Nouvelle-Aquitaine"),
            None
        );
        // Un arrondissement ne sépare pas de sa ville.
        assert_eq!(
            near(&around("75111", 0), &["Paris"], "Paris"),
            at("Paris", 0)
        );
    }
}
