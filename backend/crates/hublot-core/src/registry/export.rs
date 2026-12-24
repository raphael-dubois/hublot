//! Lecture de l'export du registre national des certifications.
//!
//! France compétences publie chaque nuit un zip de fichiers CSV, dont quatre
//! servent ici : les fiches (`Standard`), leurs thèmes (`Formacode`), les
//! organismes qui les délivrent (`Certificateurs`) et ceux qui y préparent
//! (`Partenaires`). Décompressés, ils font près de 50 Mo : ils sont lus ligne
//! par ligne, et seules les fiches utiles restent en mémoire.
//!
//! Rien n'est supposé : un fichier absent, une colonne renommée, une somme de
//! contrôle fausse ou un contenu trop gros arrêtent la lecture avec une erreur.

use std::collections::{BTreeMap, HashSet};
use std::io::{Read, Seek};

use chrono::NaiveDate;
use zip::ZipArchive;

use crate::registry::{Entry, Extract, Job, RegistryError};

/// Taille maximale d'un fichier décompressé (le plus gros fait 34 Mo).
const MAX_FILE_BYTES: u64 = 150 * 1024 * 1024;
/// Longueur maximale d'un intitulé ou d'un nom d'organisme.
const MAX_TEXT_CHARS: usize = 300;
/// Au-delà de ce nombre de mots, un intitulé décrit un programme, pas un métier.
const MAX_JOB_WORDS: usize = 8;
/// Diplômes universitaires : leur intitulé nomme une discipline, pas un métier.
const DEGREES: &[&str] = &[
    "Master",
    "Titre ingénieur",
    "Licence",
    "Bachelor",
    "Diplôme visé",
    "Diplôme conférant",
    "Diplôme d'études",
    "Doctorat",
];

/// Fiche en cours de lecture.
#[derive(Default)]
struct Draft {
    title: String,
    valid_until: Option<NaiveDate>,
    topics: Vec<String>,
    issuers: Vec<String>,
    partners: i32,
}

/// Lit le zip : certifications actives du Répertoire spécifique, et métiers du
/// répertoire national avec leurs thèmes.
pub fn read(archive: impl Read + Seek) -> Result<Extract, RegistryError> {
    let mut archive = ZipArchive::new(archive)?;
    let published_on = date_in_name(&file_name(&archive, "Standard")?)?;
    let mut certifications: BTreeMap<String, Draft> = BTreeMap::new();
    let mut jobs: BTreeMap<String, Draft> = BTreeMap::new();

    let columns = [
        "Numero_Fiche",
        "Intitule",
        "Actif",
        "Date_Fin_Enregistrement",
        "Abrege_Intitule",
    ];
    each_row(
        &mut archive,
        "Standard",
        columns,
        |[id, title, active, until, degree]| {
            let draft = Draft {
                title: clean(title),
                valid_until: NaiveDate::parse_from_str(until, "%d/%m/%Y").ok(),
                ..Draft::default()
            };
            if active != "ACTIVE" || draft.title.is_empty() {
                return;
            }
            // Une certification sans échéance lisible est écartée : on ne saurait
            // pas quand cesser de la conseiller.
            if is_number(id, "RS") && draft.valid_until.is_some() {
                certifications.insert(id.to_owned(), draft);
            } else if is_number(id, "RNCP")
                && draft.title.split(' ').count() <= MAX_JOB_WORDS
                && !DEGREES.iter().any(|name| degree.starts_with(name))
            {
                jobs.insert(id.to_owned(), draft);
            }
        },
    )?;
    each_row(
        &mut archive,
        "Formacode",
        ["Numero_Fiche", "Formacode_Libelle"],
        |[id, topic]| {
            if let Some(draft) = certifications.get_mut(id).or_else(|| jobs.get_mut(id)) {
                push_new(&mut draft.topics, clean(topic));
            }
        },
    )?;
    let columns = ["Numero_Fiche", "Nom_Certificateur"];
    each_row(&mut archive, "Certificateurs", columns, |[id, name]| {
        if let Some(draft) = certifications.get_mut(id) {
            push_new(&mut draft.issuers, pretty_name(&clean(name)));
        }
    })?;
    each_row(&mut archive, "Partenaires", ["Numero_Fiche"], |[id]| {
        if let Some(draft) = certifications.get_mut(id) {
            draft.partners += 1;
        }
    })?;

    check_contents(&certifications)?;
    Ok(finish(published_on, certifications, jobs))
}

/// Chaque fichier doit parler de la plupart des fiches : un fichier vidé ou
/// rempli autrement ne doit pas effacer les thèmes ou les organismes connus.
fn check_contents(certifications: &BTreeMap<String, Draft>) -> Result<(), RegistryError> {
    let share = |has: fn(&Draft) -> bool| {
        certifications.values().filter(|draft| has(draft)).count() * 100
            / certifications.len().max(1)
    };
    for (part, found, expected) in [
        ("Formacode", share(|draft| !draft.topics.is_empty()), 90),
        (
            "Certificateurs",
            share(|draft| !draft.issuers.is_empty()),
            80,
        ),
        ("Partenaires", share(|draft| draft.partners > 0), 30),
    ] {
        if found < expected {
            return Err(RegistryError::Format(format!(
                "{part} covers only {found}% of the certifications"
            )));
        }
    }
    Ok(())
}

fn finish(
    published_on: NaiveDate,
    certifications: BTreeMap<String, Draft>,
    jobs: BTreeMap<String, Draft>,
) -> Extract {
    let certifications: Vec<Entry> = certifications
        .into_iter()
        .map(|(id, mut draft)| {
            draft.topics.extend(caces_code(&draft.title));
            Entry {
                id,
                issuer: join_issuers(&draft.issuers),
                title: draft.title,
                topics: draft.topics,
                valid_until: draft.valid_until,
                partners: draft.partners,
                url: None,
            }
        })
        .collect();

    // Un métier n'est utile que par les thèmes d'au moins une certification.
    let known: HashSet<&str> = certifications
        .iter()
        .flat_map(|entry| entry.topics.iter().map(String::as_str))
        .collect();
    let mut topics_by_title: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for draft in jobs.into_values() {
        for topic in draft.topics {
            if known.contains(topic.as_str()) {
                push_new(
                    topics_by_title.entry(draft.title.clone()).or_default(),
                    topic,
                );
            }
        }
    }
    let jobs = topics_by_title
        .into_iter()
        .map(|(title, topics)| Job { title, topics })
        .collect();

    Extract {
        published_on,
        certifications,
        jobs,
    }
}

/// Lit un fichier de l'archive ligne par ligne, et donne à `use_row` les
/// colonnes demandées, dans l'ordre demandé.
fn each_row<R: Read + Seek, const N: usize>(
    archive: &mut ZipArchive<R>,
    part: &str,
    columns: [&str; N],
    mut use_row: impl FnMut([&str; N]),
) -> Result<(), RegistryError> {
    let name = file_name(archive, part)?;
    let mut file = archive.by_name(&name)?.take(MAX_FILE_BYTES);
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(b';')
        .from_reader(&mut file);
    let headers = reader.headers()?.clone();
    let mut places = [0; N];
    for (place, column) in places.iter_mut().zip(columns) {
        *place = (headers.iter())
            .position(|header| header == column)
            .ok_or_else(|| RegistryError::Format(format!("{part} has no column {column}")))?;
    }
    let mut row = csv::StringRecord::new();
    while reader.read_record(&mut row)? {
        use_row(places.map(|place| row.get(place).unwrap_or_default().trim()));
    }
    drop(reader);
    if file.limit() == 0 {
        return Err(RegistryError::Format(format!("{part} is too large")));
    }
    Ok(())
}

/// Nom complet d'un fichier de l'archive : `…_Standard_2026_12_23.csv`.
fn file_name<R: Read + Seek>(archive: &ZipArchive<R>, part: &str) -> Result<String, RegistryError> {
    let wanted = format!("_{part}_");
    archive
        .file_names()
        .filter_map(Result::ok)
        .find(|name| name.contains(&wanted) && name.ends_with(".csv"))
        .map(|name| name.into_owned())
        .ok_or_else(|| RegistryError::Format(format!("no {part} file in the archive")))
}

/// Date des données, écrite à la fin du nom des fichiers.
fn date_in_name(name: &str) -> Result<NaiveDate, RegistryError> {
    let stem = name.trim_end_matches(".csv");
    stem.char_indices()
        .rev()
        .nth("2026_12_23".len() - 1)
        .and_then(|(start, _)| NaiveDate::parse_from_str(&stem[start..], "%Y_%m_%d").ok())
        .ok_or_else(|| RegistryError::Format(format!("no date in the file name {name}")))
}

/// Vrai pour un numéro de fiche : le préfixe, puis des chiffres.
fn is_number(id: &str, prefix: &str) -> bool {
    id.strip_prefix(prefix).is_some_and(|digits| {
        (1..=7).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit())
    })
}

/// Texte sur une ligne, sans espace en double ni caractère de contrôle, borné.
fn clean(text: &str) -> String {
    text.split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(MAX_TEXT_CHARS)
        .collect()
}

fn push_new(list: &mut Vec<String>, value: String) {
    if !value.is_empty() && !list.contains(&value) {
        list.push(value);
    }
}

/// « CACES R489 » : le nom courant, que l'intitulé officiel écrit
/// « Certificat d'aptitude à conduire en sécurité […] recommandation 489 ».
fn caces_code(title: &str) -> Option<String> {
    let (_, after) = title.split_once("ecommandation ")?;
    let number: String = after.chars().take_while(char::is_ascii_digit).collect();
    (title.contains("CACES") && !number.is_empty()).then(|| format!("CACES R{number}"))
}

/// Un ou deux organismes par leur nom, davantage par leur nombre.
fn join_issuers(names: &[String]) -> Option<String> {
    match names {
        [] => None,
        [one] => Some(one.clone()),
        [first, second] => Some(format!("{first}, {second}")),
        [first, others @ ..] => Some(format!("{first} et {} autres organismes", others.len())),
    }
}

/// Mots de liaison : en minuscules dans un nom.
const LINKS: &[&str] = &[
    "a", "au", "aux", "d", "d'", "dans", "de", "des", "du", "en", "et", "l", "l'", "la", "le",
    "les", "of", "ou", "par", "pour", "sur", "un", "une",
];
/// Mots courts qui ne sont pas des sigles.
const SHORT_WORDS: &[&str] = &[
    "air", "art", "bio", "bon", "eau", "feu", "for", "jeu", "les", "mer", "mon", "net", "non",
    "sud", "the", "vie", "vin", "web",
];
/// Mots fréquents dont le registre a perdu les accents.
const ACCENTS: &[(&str, &str)] = &[
    ("academie", "académie"),
    ("associes", "associés"),
    ("aupres", "auprès"),
    ("batiment", "bâtiment"),
    ("beaute", "beauté"),
    ("biodiversite", "biodiversité"),
    ("charge", "chargé"),
    ("comite", "comité"),
    ("competences", "compétences"),
    ("confederation", "confédération"),
    ("creation", "création"),
    ("developpement", "développement"),
    ("ecole", "école"),
    ("ecoles", "écoles"),
    ("ecologique", "écologique"),
    ("economie", "économie"),
    ("editions", "éditions"),
    ("education", "éducation"),
    ("energie", "énergie"),
    ("etablissement", "établissement"),
    ("etat", "état"),
    ("etudes", "études"),
    ("federation", "fédération"),
    ("francais", "français"),
    ("francaise", "française"),
    ("generale", "générale"),
    ("hygiene", "hygiène"),
    ("ingenierie", "ingénierie"),
    ("interieur", "intérieur"),
    ("metallurgie", "métallurgie"),
    ("metiers", "métiers"),
    ("ministere", "ministère"),
    ("numerique", "numérique"),
    ("prevention", "prévention"),
    ("privee", "privée"),
    ("qualite", "qualité"),
    ("region", "région"),
    ("regionale", "régionale"),
    ("reseau", "réseau"),
    ("sante", "santé"),
    ("secretariat", "secrétariat"),
    ("securite", "sécurité"),
    ("societe", "société"),
    ("solidarites", "solidarités"),
    ("souverainete", "souveraineté"),
    ("superieur", "supérieur"),
    ("superieure", "supérieure"),
    ("universite", "université"),
];

/// Nom d'organisme lisible : le registre écrit tout en capitales, sans accent.
/// « MINISTERE DU TRAVAIL ET DES SOLIDARITES » devient « Ministère du Travail ».
fn pretty_name(name: &str) -> String {
    if name.chars().any(char::is_lowercase) {
        return name.to_owned();
    }
    let name = name.replace("' ", "'");
    // Un ministère est connu par le début de son nom.
    let short = match name.strip_prefix("MINISTERE ") {
        Some(_) => name.split([',']).next().unwrap_or(&name),
        None => &name,
    };
    let short = match short.split_once(" ET ") {
        Some((start, _)) if short.starts_with("MINISTERE ") => start,
        _ => short,
    };
    let mut pretty = String::with_capacity(short.len());
    // Coupe après une espace, une apostrophe ou un trait d'union, sans les perdre.
    for part in short.split_inclusive([' ', '\'', '-']) {
        let lower = part.to_lowercase();
        let word = lower.trim_end_matches([' ', '-']);
        if pretty.is_empty() || !LINKS.contains(&word) {
            pretty.push_str(&pretty_word(part, &lower, word));
        } else {
            pretty.push_str(&lower);
        }
    }
    pretty
}

/// Garde un sigle en capitales ; met une majuscule et ses accents à un mot.
fn pretty_word(part: &str, lower: &str, word: &str) -> String {
    let letters: Vec<char> = word.chars().filter(|c| c.is_alphanumeric()).collect();
    let is_short = letters.len() <= 3 && !LINKS.contains(&word) && !SHORT_WORDS.contains(&word);
    let is_code =
        letters.iter().any(char::is_ascii_digit) || !letters.iter().any(|c| "aeiouy".contains(*c));
    if is_short || is_code {
        return part.to_owned();
    }
    let accented = match ACCENTS.iter().find(|(plain, _)| *plain == word) {
        Some((_, accented)) => lower.replacen(word, accented, 1),
        None => lower.to_owned(),
    };
    let mut chars = accented.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => accented,
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Cursor, Write};

    use zip::write::SimpleFileOptions;

    use super::*;

    const STANDARD: &str = "\
\"Id_Fiche\";\"Numero_Fiche\";\"Intitule\";\"Abrege_Intitule\";\"Date_Fin_Enregistrement\";\"Actif\"
\"1\";\"RS7229\";\"Certification  TOEIC \";\"\";\"18/07/2030\";\"ACTIVE\"
\"2\";\"RS6869\";\"Certificat (CACES) - recommandation 489 catégorie 3\";\"\";\"31/10/2029\";\"ACTIVE\"
\"3\";\"RS12\";\"Ancienne; avec un point-virgule\";\"\";\"01/01/2020\";\"INACTIVE\"
\"4\";\"RS13\";\"Sans échéance\";\"\";\"\";\"ACTIVE\"
\"5\";\"RNCP100\";\"Cariste d'entrepôt\";\"Titre professionnel\";\"01/01/2029\";\"ACTIVE\"
\"6\";\"RNCP101\";\"Logistique\";\"Master\";\"01/01/2029\";\"ACTIVE\"
\"7\";\"RNCP102\";\"Fleuriste\";\"Titre professionnel\";\"01/01/2029\";\"ACTIVE\"
";
    const TOPICS: &str = "\
\"Numero_Fiche\";\"Formacode_Code\";\"Formacode_Libelle\"
\"RS7229\";\"15234\";\"Anglais\"
\"RS6869\";\"31768\";\"Chariot automoteur\"
\"RNCP100\";\"31768\";\"Chariot automoteur\"
\"RNCP100\";\"31845\";\"Magasinage\"
\"RNCP102\";\"21037\";\"Fleuristerie\"
";
    const ISSUERS: &str = "\
\"Numero_Fiche\";\"Siret_Certificateur\";\"Nom_Certificateur\"
\"RS7229\";\"\t480\";\"EDUCATIONAL TESTING SERVICE\"
\"RS6869\";\"\t775\";\"INSTITUT NATIONAL RECHERCHE SECURITE\"
";
    const PARTNERS: &str = "\
\"Numero_Fiche\";\"Nom_Partenaire\";\"Siret_Partenaire\";\"Habilitation_Partenaire\"
\"RS7229\";\"A\";\"1\";\"HABILITATION_ORGA_FORM\"
\"RS7229\";\"B\";\"2\";\"HABILITATION_ORGA_FORM\"
\"RNCP100\";\"C\";\"3\";\"HABILITATION_FORMER\"
";

    /// Un zip comme celui du registre, avec les quatre fichiers utiles.
    fn archive(standard: &str, topics: &str, issuers: &str, partners: &str) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (part, content) in [
            ("Standard", standard),
            ("Formacode", topics),
            ("Certificateurs", issuers),
            ("Partenaires", partners),
        ] {
            if !content.is_empty() {
                let name = format!("export_fiches_CSV_{part}_2026_12_23.csv");
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
                zip.write_all(content.as_bytes()).unwrap();
            }
        }
        zip.finish().unwrap().into_inner()
    }

    fn read_bytes(bytes: Vec<u8>) -> Result<Extract, RegistryError> {
        read(Cursor::new(bytes))
    }

    #[test]
    fn active_certifications_come_with_their_details() {
        let extract = read_bytes(archive(STANDARD, TOPICS, ISSUERS, PARTNERS)).unwrap();
        assert_eq!(extract.published_on, "2026-12-23".parse().unwrap());
        let ids: Vec<&str> = (extract.certifications.iter())
            .map(|entry| entry.id.as_str())
            .collect();
        assert_eq!(
            ids,
            ["RS6869", "RS7229"],
            "neither expired nor undated ones"
        );

        let toeic = &extract.certifications[1];
        assert_eq!(toeic.title, "Certification TOEIC");
        assert_eq!(toeic.issuer.as_deref(), Some("Educational Testing Service"));
        assert_eq!(toeic.topics, ["Anglais"]);
        assert_eq!(toeic.valid_until, "2030-07-18".parse().ok());
        assert_eq!(toeic.partners, 2);
        // Le nom que tout le monde emploie est ajouté aux thèmes.
        assert_eq!(
            extract.certifications[0].topics,
            ["Chariot automoteur", "CACES R489"]
        );
        // Un métier, avec les seuls thèmes qu'une certification partage.
        assert_eq!(
            extract.jobs,
            [Job {
                title: "Cariste d'entrepôt".to_owned(),
                topics: vec!["Chariot automoteur".to_owned()]
            }]
        );
    }

    #[test]
    fn a_change_of_format_is_an_error() {
        let renamed = STANDARD.replace("\"Actif\"", "\"Etat\"");
        let no_topic = TOPICS.lines().next().unwrap();
        for (what, bytes) in [
            (
                "a renamed column",
                archive(&renamed, TOPICS, ISSUERS, PARTNERS),
            ),
            ("a missing file", archive(STANDARD, TOPICS, ISSUERS, "")),
            (
                "an empty file",
                archive(STANDARD, no_topic, ISSUERS, PARTNERS),
            ),
            ("not an archive", b"<html>maintenance</html>".to_vec()),
        ] {
            assert!(read_bytes(bytes).is_err(), "{what}");
        }
        // Un octet abîmé en chemin : la somme de contrôle le révèle.
        let mut damaged = archive(STANDARD, TOPICS, ISSUERS, PARTNERS);
        damaged[120] ^= 0xFF;
        assert!(read_bytes(damaged).is_err());
        let mut cut = archive(STANDARD, TOPICS, ISSUERS, PARTNERS);
        cut.truncate(cut.len() / 2);
        assert!(read_bytes(cut).is_err());
    }

    #[test]
    fn text_in_another_encoding_is_an_error() {
        // « é » en Latin-1 : un octet seul, invalide en UTF-8.
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for part in ["Standard", "Formacode", "Certificateurs", "Partenaires"] {
            let name = format!("export_fiches_CSV_{part}_2026_12_23.csv");
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(b"\"Numero_Fiche\";\"Intitule\";\"Actif\";\"Date_Fin_Enregistrement\";\"Abrege_Intitule\"\n").unwrap();
            zip.write_all(b"\"RS1\";\"Qualit\xE9\";\"ACTIVE\";\"01/01/2030\";\"\"\n")
                .unwrap();
        }
        let error = read_bytes(zip.finish().unwrap().into_inner()).unwrap_err();
        assert!(matches!(error, RegistryError::File(_)), "{error}");
    }

    #[test]
    fn names_in_capitals_become_readable() {
        for (raw, pretty) in [
            (
                "MINISTERE DU TRAVAIL ET DES SOLIDARITES",
                "Ministère du Travail",
            ),
            (
                "MINISTERE DE LA TRANSITION ECOLOGIQUE, DE LA BIODIVERSITE",
                "Ministère de la Transition Écologique",
            ),
            (
                "MINISTERE DE L' INTERIEUR ET DES OUTRE-MER",
                "Ministère de l'Intérieur",
            ),
            ("CCI FRANCE", "CCI France"),
            ("EDITIONS ENI", "Éditions ENI"),
            ("ECOLE DU VIN DE FRANCE", "École du Vin de France"),
            ("BI'COM", "BI'COM"),
            ("ADXF2", "ADXF2"),
            // Déjà lisible : inchangé.
            ("France Compétences", "France Compétences"),
        ] {
            assert_eq!(pretty_name(raw), pretty);
        }
        let names: Vec<String> = ["A", "B", "C"].map(str::to_owned).to_vec();
        assert_eq!(join_issuers(&names[..0]), None);
        assert_eq!(join_issuers(&names[..2]).as_deref(), Some("A, B"));
        assert_eq!(
            join_issuers(&names).as_deref(),
            Some("A et 2 autres organismes")
        );
    }

    #[test]
    fn only_registry_numbers_are_kept() {
        assert!(is_number("RS7229", "RS"));
        for refused in ["RNCP7229", "RS", "RS12a", "RS 12", "RS12345678", "rs7229"] {
            assert!(!is_number(refused, "RS"), "{refused}");
        }
        assert!(date_in_name("export_Standard_2026_12_23.csv").is_ok());
        assert!(date_in_name("Standard.csv").is_err());
        assert!(date_in_name("é_2026_13_40.csv").is_err());
    }
}
