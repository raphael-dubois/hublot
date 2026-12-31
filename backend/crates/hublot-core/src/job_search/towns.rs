//! Les communes de France, embarquées dans Hublot : suggestions pendant la frappe,
//! commune qu'un texte désigne, distances. Ce que la personne tape ne part vers aucun
//! service.
//!
//! `data/communes.csv` vient de geo.api.gouv.fr (Licence Ouverte) ;
//! `examples/refresh_towns.rs` la régénère. Les communes hors département, comme en
//! Polynésie, n'y sont pas : le service d'offres les range avec les pays étrangers.

use std::sync::LazyLock;

use serde::{Serialize, Serializer};

use crate::domain::job_search::{DEFAULT_RADIUS_KM, JobCriteria};
use crate::domain::similar::plain_words;
use crate::job_search::place;

/// Suggestions données pour un début de nom (contrat, section 4.15).
const MAX_SUGGESTIONS: usize = 8;
/// Une commune porte parfois le nom d'un département. En dessous de ce nombre
/// d'habitants, « Landes » ou « Creuse » désigne le département.
const KNOWN_TOWN: u32 = 10_000;

/// Noms que le service d'offres donne à une commune, à la place ou en plus du sien :
/// l'ancien nom d'une commune fusionnée, un nom anglais, un quartier d'affaires.
/// (Relevés le 26 décembre 2026 parmi ses 1 200 villes les plus citées en France.)
const OTHER_NAMES: &[(&str, &str)] = &[
    ("Ancenis", "44003"),
    ("Dunkirk", "59183"),
    ("Éragny", "95218"),
    ("Évry", "91228"),
    ("La Defense", "92062"),
    ("Lamballe", "22093"),
    ("Le Chesnay", "78158"),
    ("Louhans", "71263"),
    ("Oullins", "69149"),
    ("Pierre-Bénite", "69149"),
    ("Sophia Antipolis", "06152"),
    ("Vire", "14762"),
];

/// Commune, ou arrondissement de Paris, Lyon ou Marseille (`Town` du contrat).
#[derive(Debug, Serialize)]
pub struct Town {
    /// Code INSEE.
    pub code: &'static str,
    pub name: &'static str,
    /// Codes postaux, séparés par des barres.
    #[serde(serialize_with = "as_list")]
    postal_codes: &'static str,
    #[serde(flatten)]
    pub department: &'static Department,
    /// Au millième de degré.
    #[serde(skip)]
    latitude: f64,
    #[serde(skip)]
    longitude: f64,
    #[serde(skip)]
    population: u32,
    /// Le nom, tel que [`key`] l'écrit.
    #[serde(skip)]
    key: String,
    /// Première lettre de chacun de ses mots, un bit par lettre.
    #[serde(skip)]
    initials: u32,
}

#[derive(Debug, Serialize)]
pub struct Department {
    #[serde(rename = "department")]
    pub name: &'static str,
    #[serde(rename = "department_code")]
    pub code: &'static str,
    #[serde(skip)]
    pub region: &'static str,
}

fn as_list<S: Serializer>(codes: &str, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(codes.split('|'))
}

/// Lignes d'une liste embarquée, sans son commentaire ni ses titres, coupées en `N`
/// cases. Un test lit chaque liste : elles ne peuvent pas être mal formées ici.
fn rows<const N: usize>(list: &'static str) -> impl Iterator<Item = [&'static str; N]> {
    list.lines().skip(2).map(|line| {
        let cells: Vec<&str> = line.split(';').collect();
        cells.try_into().expect("an embedded list is valid")
    })
}

static DEPARTMENTS: LazyLock<Vec<Department>> = LazyLock::new(|| {
    rows(include_str!("../../data/departements.csv"))
        .map(|[code, name, region]| Department { name, code, region })
        .collect()
});

/// Des plus peuplées aux moins peuplées : les premières trouvées sont les bonnes.
static TOWNS: LazyLock<Vec<Town>> = LazyLock::new(|| {
    let number = |text: &str| -> f64 { text.parse().expect("an embedded list is valid") };
    let mut towns: Vec<Town> = rows(include_str!("../../data/communes.csv"))
        .map(
            |[code, name, postal_codes, latitude, longitude, population]| {
                let key = key(name);
                Town {
                    code,
                    name,
                    postal_codes,
                    department: DEPARTMENTS
                        .iter()
                        .find(|department| code.starts_with(department.code))
                        .expect("an embedded town has a department"),
                    latitude: number(latitude) / 1_000.0,
                    longitude: number(longitude) / 1_000.0,
                    population: number(population) as u32,
                    initials: key.split(' ').fold(0, |all, word| all | initial(word)),
                    key,
                }
            },
        )
        .collect();
    towns.sort_by_key(|town| std::cmp::Reverse(town.population));
    towns
});

/// Les mêmes par nom, pour retrouver sans tout relire les cent villes d'une annonce.
/// Entre homonymes, la plus peuplée d'abord.
static BY_NAME: LazyLock<Vec<&'static Town>> = LazyLock::new(|| {
    let mut towns: Vec<&Town> = TOWNS.iter().collect();
    towns.sort_by(|a, b| a.key.cmp(&b.key));
    towns
});

impl Town {
    /// La ville entière, pour un arrondissement : une annonce dit seulement « Paris ».
    pub fn city(&'static self) -> &'static Self {
        let code = match &self.code[..3] {
            "751" => "75056",
            "693" => "69123",
            "132" => "13055",
            _ => return self,
        };
        find(code).expect("a district belongs to an embedded town")
    }

    fn is_district(&'static self) -> bool {
        self.city().code != self.code
    }

    /// Distance à vol d'oiseau entre deux communes, d'un centre à l'autre.
    pub fn distance_km(&self, other: &Self) -> f64 {
        distance_km(
            (self.latitude, self.longitude),
            (other.latitude, other.longitude),
        )
    }

    /// Son nom et de quoi la distinguer de ses homonymes : « 38240 Meylan ».
    pub fn with_postal_code(&self) -> String {
        let code = self.postal_codes.split('|').next().unwrap_or_default();
        format!("{code} {}", self.name)
    }

    /// Latitude et longitude du centre, en degrés.
    pub fn position(&self) -> (f64, f64) {
        (self.latitude, self.longitude)
    }

    /// Son nom, et ceux que le service d'offres lui donne.
    pub fn names(&'static self) -> impl Iterator<Item = &'static str> {
        let others = OTHER_NAMES.iter().filter(|(_, code)| *code == self.code);
        std::iter::once(self.name).chain(others.map(|(name, _)| *name))
    }

    fn has_postal_code(&self, start: &str) -> bool {
        self.postal_codes
            .split('|')
            .any(|code| code.starts_with(start))
    }

    /// Vrai si l'annonce situe le poste dans ce département : « Meylan, Rhône-Alpes »,
    /// « 38500 Voiron », « Bassens (33) ». `after` : ce qui suit le nom de la ville dans
    /// le lieu de l'annonce ; `text` : l'annonce entière. Les deux tels que
    /// [`plain_words`] les écrit.
    fn is_said_by(&self, after: &[String], text: &str) -> bool {
        let (department, region) = (
            plain_words(self.department.name),
            plain_words(self.department.region),
        );
        // Les anciennes régions sont dans le nom des nouvelles : « Rhône-Alpes ».
        let named = after
            .iter()
            .any(|part| *part == department || region.contains(part.as_str()));
        named
            || text.contains(&format!(" {} {} ", self.key, self.department.code))
            || self
                .postal_codes
                .split('|')
                .any(|code| text.contains(&format!(" {code} {} ", self.key)))
    }
}

/// Distance à vol d'oiseau entre deux points donnés en degrés (formule de haversine).
pub fn distance_km(a: (f64, f64), b: (f64, f64)) -> f64 {
    const EARTH_DIAMETER_KM: f64 = 12_742.0;
    let half = |from: f64, to: f64| ((to - from).to_radians() / 2.0).sin().powi(2);
    let h = half(a.0, b.0) + a.0.to_radians().cos() * b.0.to_radians().cos() * half(a.1, b.1);
    EARTH_DIAMETER_KM * h.sqrt().asin()
}

/// Nom comparable : ni accent, ni trait d'union, ni apostrophe. « St » vaut « Saint »,
/// et « Paris 11e arrondissement », « Paris 11 ».
fn key(name: &str) -> String {
    let words: Vec<String> = plain_words(name)
        .split(' ')
        .filter(|word| !matches!(*word, "arrondissement" | "cedex"))
        .map(|word| {
            let number = word.trim_end_matches(char::is_alphabetic);
            match word {
                "st" => "saint".to_owned(),
                "ste" => "sainte".to_owned(),
                // « Villefranche s/Saône ».
                "s" => "sur".to_owned(),
                _ if !number.is_empty() && matches!(&word[number.len()..], "e" | "er" | "eme") => {
                    number.to_owned()
                }
                _ => word.to_owned(),
            }
        })
        .collect();
    words.join(" ")
}

/// Première lettre d'un mot, en un bit. Deux lettres peuvent partager le leur : il écarte
/// une commune, il ne la choisit pas.
fn initial(word: &str) -> u32 {
    word.bytes().next().map_or(0, |first| 1 << (first % 32))
}

/// Commune qui a ce code INSEE.
pub fn find(code: &str) -> Option<&'static Town> {
    TOWNS.iter().find(|town| town.code == code)
}

/// Communes qu'un nom peut désigner, de la plus probable à la moins probable.
///
/// D'abord une commune bien plus grande que les autres dont le nom commence ainsi :
/// « Évry » est devenue Évry-Courcouronnes et « Cherbourg », Cherbourg-en-Cotentin, mais
/// on les appelle toujours par leur ancien nom. Évry est aussi un village de l'Yonne.
/// Ensuite, les homonymes, des plus peuplées aux moins peuplées.
fn named(name: &str) -> Vec<&'static Town> {
    let key = key(name);
    let other_name = OTHER_NAMES
        .iter()
        .find(|(other, _)| self::key(other) == key);
    if let Some(town) = other_name.and_then(|(_, code)| find(code)) {
        return vec![town];
    }
    let start = BY_NAME.partition_point(|town| town.key < key);
    let longer = format!("{key} ");
    let (same, mut longer): (Vec<&Town>, Vec<&Town>) = BY_NAME[start..]
        .iter()
        .take_while(|town| town.key == key || town.key.starts_with(&longer))
        .partition(|town| town.key == key);
    longer.sort_by_key(|town| std::cmp::Reverse(town.population));
    // « Saint » ou « La » : trop de grandes communes commencent ainsi.
    let rival = same
        .first()
        .or(longer.get(1))
        .map_or(0, |town| town.population);
    let renamed = longer.first().filter(|town| town.population > 5 * rival);
    renamed.copied().into_iter().chain(same).collect()
}

/// Ce que la personne a écrit : un nom, un code postal, ou les deux (« 69003 Lyon »).
struct Typed {
    name: String,
    /// Début de code postal.
    digits: String,
    /// Ancien nom d'une commune, s'il est écrit en entier.
    renamed: Option<&'static Town>,
}

impl Typed {
    fn read(text: &str) -> Self {
        let (mut words, mut digits): (Vec<String>, String) = Default::default();
        for word in key(text).split_whitespace() {
            // « Paris 11 » est un arrondissement ; « Paris 75 », un département.
            let district = matches!(words.join(" ").as_str(), "paris" | "lyon" | "marseille")
                && word.len() < 3
                && word.parse::<u8>().is_ok_and(|number| number <= 20);
            if word.bytes().all(|c| c.is_ascii_digit()) && !district {
                word.clone_into(&mut digits);
            } else {
                words.push(word.to_owned());
            }
        }
        let name = words.join(" ");
        Self {
            renamed: named(&name)
                .first()
                .copied()
                .filter(|town| town.key != name),
            name,
            digits,
        }
    }

    /// Un code postal entier désigne un arrondissement plutôt que sa ville.
    fn whole_code(&self) -> bool {
        self.digits.len() == 5
    }

    /// Rang d'une commune : 0 si elle est désignée exactement, 1 si son nom commence
    /// ainsi, 2 si un de ses mots commence ainsi. `None` si elle n'a rien à voir.
    fn rank(&self, town: &'static Town) -> Option<usize> {
        if !self.digits.is_empty() && !town.has_postal_code(&self.digits) {
            return None;
        }
        if self.name.is_empty() {
            return Some(usize::from(!self.whole_code()));
        }
        if self.renamed.is_some_and(|known| std::ptr::eq(known, town)) {
            return Some(0);
        }
        // Cette ligne est lue 35 000 fois par frappe : elle écarte presque toutes les
        // communes sans lire leur nom.
        if town.initials & initial(&self.name) == 0 {
            return None;
        }
        let begins_so = begins(&town.key, &self.name);
        if (begins_so && begins(&self.name, &town.key))
            || (self.whole_code() && town.is_district() && town.city().key == self.name)
        {
            return Some(0);
        }
        if begins_so {
            return Some(1);
        }
        town.key
            .match_indices(' ')
            .any(|(space, _)| begins(&town.key[space + 1..], &self.name))
            .then_some(2)
    }

    /// Communes qui y répondent, les mieux placées d'abord.
    fn towns(&self, max: usize) -> Vec<(usize, &'static Town)> {
        // Une case par rang, puis par genre : les communes arrivent déjà des plus
        // peuplées aux moins peuplées.
        let mut found: [Vec<(usize, &Town)>; 6] = Default::default();
        for town in TOWNS.iter() {
            if let Some(rank) = self.rank(town) {
                let after = self.whole_code() && !town.is_district();
                let shelf = &mut found[2 * rank + usize::from(after)];
                if shelf.len() < max {
                    shelf.push((rank, town));
                }
            }
        }
        let mut towns = found.concat();
        towns.truncate(max);
        towns
    }
}

/// Vrai si `name` commence par ces lettres, sans compter les espaces : « lisle » trouve
/// « L'Isle », et « la roche » comme « laroche » trouvent les deux.
fn begins(name: &str, start: &str) -> bool {
    let mut letters = name.bytes().filter(|c| *c != b' ');
    let mut wanted = start.bytes().filter(|c| *c != b' ');
    wanted.all(|c| letters.next() == Some(c))
}

/// Communes proposées pour un début de nom ou de code postal : le nom entier, le début
/// du nom, puis le début d'un mot. Chaque fois, les plus peuplées en tête.
pub fn suggest(text: &str) -> Vec<&'static Town> {
    if text.chars().filter(|c| c.is_alphanumeric()).count() < 2 {
        return Vec::new();
    }
    let towns = Typed::read(text).towns(MAX_SUGGESTIONS);
    if towns.is_empty() {
        // « Lyon, Rhône-Alpes », le lieu d'un profil : la commune qu'il désigne.
        return read_place(text).into_iter().collect();
    }
    towns.into_iter().map(|(_, town)| town).collect()
}

/// Commune qu'un lieu désigne, s'il n'en nomme qu'une.
fn read_place(place: &str) -> Option<&'static Town> {
    designated(&place::only_town(place)?)
}

/// Commune que ce texte désigne exactement, par son nom, son code postal ou les deux.
/// Entre homonymes, la plus peuplée.
pub fn designated(text: &str) -> Option<&'static Town> {
    let typed = Typed::read(text);
    if typed.name.is_empty() && !typed.whole_code() {
        return None;
    }
    let (rank, town) = typed.towns(1).pop()?;
    let known = town.population >= KNOWN_TOWN || !is_department(&typed.name);
    (rank == 0 && known).then_some(town)
}

/// Toutes les communes que ce texte désigne exactement : plusieurs pour des homonymes, ou
/// pour un code postal partagé. Un arrondissement et sa ville ne font qu'un.
pub fn namesakes(text: &str) -> Vec<&'static Town> {
    let typed = Typed::read(text);
    if typed.name.is_empty() && !typed.whole_code() {
        return Vec::new();
    }
    let mut found: Vec<&Town> = Vec::new();
    for (_, town) in typed
        .towns(usize::MAX)
        .into_iter()
        .take_while(|(rank, _)| *rank == 0)
    {
        if !found
            .iter()
            .any(|known| known.city().code == town.city().code)
        {
            found.push(town);
        }
    }
    found
}

/// Vrai pour le nom d'un département.
pub fn is_department(name: &str) -> bool {
    let name = plain_words(name);
    DEPARTMENTS
        .iter()
        .any(|known| plain_words(known.name) == name)
}

/// Complète le lieu d'une recherche : la commune que la personne a choisie, sinon celle
/// que son texte désigne (« Grenoble », « 38000 », « 69003 Lyon », « Lyon, Rhône-Alpes »),
/// et 30 km autour. Une région, plusieurs villes ou « télétravail » restent un texte.
pub fn locate(mut criteria: JobCriteria) -> JobCriteria {
    let chosen = criteria.town_code.as_deref().and_then(find);
    let town = chosen.or_else(|| read_place(criteria.place.as_deref()?));
    if let Some(town) = town {
        criteria.place = Some(town.name.to_owned());
    }
    criteria.town_code = town.map(|town| town.code.to_owned());
    criteria.radius_km = town.map(|_| criteria.radius_km.unwrap_or(DEFAULT_RADIUS_KM));
    criteria
}

/// Communes à cette distance d'une autre, elle comprise, des plus peuplées aux moins
/// peuplées. Sans les arrondissements, que le service d'offres ne connaît pas.
pub fn around(center: &'static Town, radius_km: i32) -> Vec<&'static Town> {
    TOWNS
        .iter()
        .filter(|town| !town.is_district() && is_within(center, town, radius_km).is_some())
        .collect()
}

/// Distance entre une recherche et une commune, si elle n'est pas trop loin. Zéro :
/// la commune seulement. Un arrondissement et sa ville ne font qu'un.
pub fn is_within(center: &'static Town, town: &'static Town, radius_km: i32) -> Option<i32> {
    if center.city().code == town.city().code {
        return Some(0);
    }
    // Arrondie comme à l'écran : « à 30 km » est dans les 30 km.
    let distance = center.distance_km(town).round() as i32;
    (radius_km > 0 && distance <= radius_km).then_some(distance)
}

/// Où une annonce situe son poste.
#[derive(Debug, Clone, Copy)]
pub struct Whereabouts<'a> {
    /// Tel que l'annonce l'écrit : « Bassens, Nouvelle-Aquitaine ».
    pub location: &'a str,
    /// Codes de pays, en minuscules. Le service en donne un à chaque département
    /// d'outre-mer.
    pub countries: &'a [String],
    pub text: &'a str,
}

/// Départements d'outre-mer, et leur code de pays chez le service.
const OVERSEAS: &[(&str, &str)] = &[
    ("971", "gp"),
    ("972", "mq"),
    ("973", "gf"),
    ("974", "re"),
    ("976", "yt"),
];

/// Département d'outre-mer de ce pays, pour le service d'offres.
pub fn overseas(country: &str) -> Option<&'static str> {
    let found = OVERSEAS.iter().find(|(_, code)| *code == country);
    found.map(|(department, _)| *department)
}

/// Commune d'une ville citée par une annonce.
///
/// Une commune sur vingt a une homonyme. Le pays, puis la région ou le code postal que
/// l'annonce donne les départagent ; sinon c'est la plus peuplée, la bonne 85 fois sur
/// 87. La plus proche de la recherche serait un mauvais choix : une annonce de Bassens,
/// en Gironde, passerait pour un poste de Bassens, en Savoie.
pub fn of_offer(city: &str, whereabouts: Whereabouts) -> Option<&'static Town> {
    let mut towns = named(city);
    if towns.len() > 1 {
        let Whereabouts {
            location,
            countries,
            text,
        } = whereabouts;
        let mut parts = location.split(',').map(plain_words);
        // Le lieu mis en avant ne précise que sa propre ville.
        let after: Vec<String> = match parts.next() {
            Some(first) if key(&first) == key(city) => parts
                .filter(|part| !matches!(part.as_str(), "" | "fr" | "france"))
                .collect(),
            _ => Vec::new(),
        };
        let country = |town: &Town| {
            let overseas = OVERSEAS
                .iter()
                .find(|(code, _)| *code == town.department.code);
            overseas.map_or("fr", |(_, country)| country)
        };
        // Cadremploi range l'outre-mer en France, et l'appelle « Outre Mer » ou
        // « Dom-Tom / Etranger ».
        let far = after
            .iter()
            .any(|part| part == "outre mer" || part.starts_with("dom tom"));
        keep_if_any(&mut towns, |town| match far {
            true => country(town) != "fr",
            false => countries.iter().any(|code| code == country(town)),
        });
        let text = format!(" {} ", plain_words(&format!("{location} {text}")));
        keep_if_any(&mut towns, |town| town.is_said_by(&after, &text));
    }
    towns.first().copied()
}

/// Garde les communes qui répondent à cet indice. S'il ne convient à aucune, il ne dit
/// rien.
fn keep_if_any(towns: &mut Vec<&'static Town>, fits: impl Fn(&'static Town) -> bool) {
    if towns.iter().any(|town| fits(town)) {
        towns.retain(|town| fits(town));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(text: &str) -> Vec<&'static str> {
        suggest(text).iter().map(|town| town.name).collect()
    }

    fn town(code: &str) -> &'static Town {
        find(code).unwrap()
    }

    #[test]
    fn the_embedded_lists_are_valid() {
        assert!(TOWNS.len() > 34_000 && DEPARTMENTS.len() == 101);
        for town in TOWNS.iter() {
            assert!(
                !town.key.is_empty() && !town.postal_codes.is_empty(),
                "{town:?}"
            );
            assert!((-22.0..52.0).contains(&town.latitude), "{town:?}");
            assert!((-64.0..56.0).contains(&town.longitude), "{town:?}");
        }
        assert_eq!(town("75111").city().name, "Paris");
        assert_eq!(town("38185").city().name, "Grenoble");
    }

    #[test]
    fn a_town_is_written_as_the_contract_says() {
        assert_eq!(
            serde_json::to_value(town("38185")).unwrap(),
            serde_json::json!({
                "code": "38185", "name": "Grenoble", "postal_codes": ["38000", "38100"],
                "department": "Isère", "department_code": "38"
            })
        );
    }

    #[test]
    fn suggestions_start_with_the_whole_name_then_the_largest_towns() {
        assert_eq!(names("Grenoble")[0], "Grenoble");
        assert_eq!(names("gre")[0], "Grenoble");
        assert_eq!(names("lyon")[0], "Lyon");
        assert!(names("lyon")[1].starts_with("Lyon "), "then its districts");
        // Le début d'un mot, après ceux dont le nom commence ainsi.
        assert_eq!(names("hères"), ["Hères", "Saint-Martin-d'Hères"]);
        // Accents, traits d'union, apostrophes et « St » ne comptent pas.
        for text in [
            "St Martin d'heres",
            "saint-martin-d hères",
            "st martin dheres",
        ] {
            assert_eq!(names(text), ["Saint-Martin-d'Hères"], "{text}");
        }
        assert_eq!(names("lisle dabeau"), ["L'Isle-d'Abeau"]);
        assert_eq!(names("villefranche s/saone"), ["Villefranche-sur-Saône"]);
        assert!(names("saint").len() == MAX_SUGGESTIONS);
        assert!(names("g").is_empty() && names(" - ").is_empty() && names("xyzz").is_empty());
        // Le lieu d'un profil, une fois écrit en entier.
        assert_eq!(names("Lyon, Rhône-Alpes"), ["Lyon"]);
        assert!(names("Lyon ou Rennes").is_empty() && names("Télétravail").is_empty());
    }

    #[test]
    fn digits_look_for_a_postal_code() {
        assert_eq!(names("38000"), ["Grenoble"]);
        assert_eq!(names("3810"), ["Grenoble"]);
        assert_eq!(names("75")[0], "Paris");
        assert_eq!(names("75011"), ["Paris 11e", "Paris"]);
        assert_eq!(names("69003 Ly"), ["Lyon 3e", "Lyon"]);
        // La plus peuplée, même si une autre n'a que ce code postal.
        assert_eq!(names("13100")[0], "Aix-en-Provence");
        assert_eq!(names("paris 11e")[0], "Paris 11e");
        assert_eq!(names("paris 1")[0], "Paris 1er");
    }

    fn located(place: &str) -> Option<(&'static str, i32)> {
        let criteria = JobCriteria {
            query: "IT".to_owned(),
            place: Some(place.to_owned()),
            town_code: None,
            radius_km: None,
            contract_type: None,
            posted_within_days: 30,
            sites: Vec::new(),
        };
        let found = locate(criteria.clone());
        let Some(code) = &found.town_code else {
            assert_eq!(found, criteria, "a free text stays as it is");
            return None;
        };
        let town = town(code);
        assert_eq!(found.place.as_deref(), Some(town.name));
        Some((town.name, found.radius_km.unwrap()))
    }

    #[test]
    fn a_town_is_found_in_what_people_write() {
        for (text, name) in [
            ("Grenoble", "Grenoble"),
            ("38000", "Grenoble"),
            ("grenoble (38)", "Grenoble"),
            ("69003 Lyon", "Lyon 3e"),
            ("Lyon 3ème arrondissement", "Lyon 3e"),
            ("Paris 11e", "Paris 11e"),
            ("Paris (75)", "Paris"),
            ("Marseille (13)", "Marseille"),
            ("Lyon, Rhône-Alpes", "Lyon"),
            ("Lyon, Auvergne-Rhône-Alpes, France", "Lyon"),
            ("Aix en Provence", "Aix-en-Provence"),
            ("St Etienne", "Saint-Étienne"),
            ("Saint-Denis", "Saint-Denis"),
            // Un ancien nom, toujours employé.
            ("Évry", "Évry-Courcouronnes"),
            ("Cherbourg", "Cherbourg-en-Cotentin"),
            ("Saint-Ouen", "Saint-Ouen-sur-Seine"),
            ("Levallois", "Levallois-Perret"),
            // Une ville, même si c'est aussi un département.
            ("Vienne", "Vienne"),
        ] {
            assert_eq!(located(text), Some((name, 30)), "{text}");
        }
        for text in [
            "Bretagne",
            "Rennes ou Brest",
            "Nantes ou télétravail",
            "Télétravail",
            "France",
            "La Réunion",
            "Landes",
            // Le début de beaucoup de noms n'en désigne aucun.
            "Saint",
            "La",
            "gren",
            "69",
            "99999",
            "???",
        ] {
            assert_eq!(located(text), None, "{text}");
        }
    }

    #[test]
    fn a_chosen_town_wins_and_keeps_its_distance() {
        let mut criteria = JobCriteria {
            query: "IT".to_owned(),
            place: Some("Saint-Denis".to_owned()),
            town_code: Some("93066".to_owned()),
            radius_km: Some(10),
            contract_type: None,
            posted_within_days: 30,
            sites: Vec::new(),
        };
        assert_eq!(locate(criteria.clone()), criteria);
        // Une commune fusionnée depuis : son nom la retrouve, ou reste un texte.
        criteria.town_code = Some("38999".to_owned());
        criteria.place = Some("Grenoble".to_owned());
        let found = locate(criteria.clone());
        assert_eq!(
            (found.town_code.as_deref(), found.radius_km),
            (Some("38185"), Some(10))
        );
        criteria.place = Some("Nulle-Part".to_owned());
        let found = locate(criteria);
        assert_eq!((found.town_code, found.radius_km), (None, None));
    }

    #[test]
    fn distances_go_from_one_centre_to_the_other() {
        let grenoble = town("38185");
        let km = |code: &str, radius| is_within(grenoble, town(code), radius);
        assert_eq!(km("38185", 0), Some(0));
        assert_eq!(km("38563", 30), Some(24), "Voiron");
        assert_eq!(km("38563", 20), None);
        // Dix kilomètres, c'est aussi la commune d'à côté ; zéro, non.
        assert_eq!(km("38421", 10), Some(4), "Saint-Martin-d'Hères");
        assert_eq!(km("38421", 0), None);
        // Un arrondissement cherche dans toute sa ville.
        assert_eq!(is_within(town("75111"), town("75056"), 0), Some(0));

        let near = around(grenoble, 10);
        assert_eq!(near[0].name, "Grenoble");
        assert!(
            near.windows(2)
                .all(|pair| pair[0].population >= pair[1].population)
        );
        assert_eq!(around(grenoble, 0).len(), 1);
        assert_eq!(around(town("69383"), 0)[0].name, "Lyon", "never a district");
        // Outre-mer.
        let reunion = around(town("97411"), 30);
        assert!(reunion.iter().all(|town| town.department.code == "974") && reunion.len() > 5);
    }

    #[test]
    fn an_offer_says_which_namesake_it_means() {
        let of = |city: &str, location: &str, countries: &[&str], text: &str| {
            let countries: Vec<String> = countries.iter().map(|c| (*c).to_owned()).collect();
            let found = Whereabouts {
                location,
                countries: &countries,
                text,
            };
            of_offer(city, found).map(|town| town.department.code)
        };
        // Bassens : Savoie et Gironde.
        assert_eq!(
            of("Bassens", "Bassens, Rhône-Alpes", &["fr"], ""),
            Some("73")
        );
        assert_eq!(
            of("Bassens", "Bassens, SAVOIE, fr", &["fr"], ""),
            Some("73")
        );
        assert_eq!(
            of(
                "Bassens",
                "Bassens, France",
                &["fr"],
                "Basé à Bassens (73)."
            ),
            Some("73")
        );
        assert_eq!(of("Bassens", "73000 Bassens", &["fr"], ""), Some("73"));
        // Rien ne le dit : la plus peuplée.
        assert_eq!(of("Bassens", "Bassens, France", &["fr"], ""), Some("33"));
        // Le lieu mis en avant ne dit rien des autres villes de l'annonce.
        assert_eq!(of("Bassens", "Chambéry, Savoie", &["fr"], ""), Some("33"));
        // L'outre-mer a son code de pays, ou un nom à lui.
        assert_eq!(
            of("Saint-Denis", "Saint-Denis, France", &["fr"], ""),
            Some("93")
        );
        assert_eq!(of("Saint-Denis", "Saint-Denis", &["re"], ""), Some("974"));
        assert_eq!(
            of("Saint-Denis", "Saint-Denis, Outre Mer", &["fr"], ""),
            Some("974")
        );
        // Les noms que le service emploie.
        for (city, department) in [("Cherbourg", "50"), ("Dunkirk", "59"), ("La Defense", "92")] {
            assert_eq!(of(city, city, &["fr"], ""), Some(department), "{city}");
        }
        assert_eq!(of("Tallinn", "Tallinn", &["ee"], ""), None);
    }
}
