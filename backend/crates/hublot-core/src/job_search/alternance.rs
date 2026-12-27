//! La bonne alternance (<https://api.apprentissage.beta.gouv.fr>), le service public de
//! l'alternance : offres de France Travail, de sites partenaires, d'entreprises et de CFA.
//!
//! Elle s'ajoute à freehire pour une alternance, si le serveur a sa clé
//! (`LA_BONNE_ALTERNANCE_KEY`). Elle est gratuite, pour les services gratuits pour les
//! candidats. Ce client suit sa documentation (`GET /job/v1/search`, décembre 2026) ; un
//! champ absent ou d'un autre type n'empêche pas de lire le reste.
//!
//! Elle ne connaît pas les mots, seulement les codes de métier ([`trades`]) : Hublot
//! relit donc chaque intitulé. Les entreprises « à fort potentiel » qu'elle ajoute
//! (`recruiters`) ne sont pas des offres.

use async_trait::async_trait;
use reqwest::{Client, Url};
use serde::Deserialize;
use serde_json::Value;
use time::format_description::well_known::Rfc3339;
use time::{OffsetDateTime, SignedDuration, UtcOffset};

use crate::domain::enums::{ContractType, RemotePolicy};
use crate::domain::job_search::{DEFAULT_RADIUS_KM, JobCriteria, OFFER_TEXT_MAX};
use crate::domain::similar::{plain_words, title_words};
use crate::domain::validate::SHORT_TEXT_MAX;
use crate::job_search::domains;
use crate::job_search::place::Place;
use crate::job_search::towns::{self, Town, Whereabouts};
use crate::job_search::words::Words;
use crate::job_search::{
    Found, FoundOffer, OfferSource, SourceError, arrange, calling, reading, sites, trades,
};

const ADDRESS: &str = "https://api.apprentissage.beta.gouv.fr/api/job/v1/search";
/// Offres données au plus par chacune de ses trois sources.
const PER_SOURCE: usize = 150;
/// Codes de métier demandés au plus, les plus larges d'abord.
const MAX_CODES: usize = 100;
/// Distance demandée pour « la commune seulement » : le service mesure depuis son centre.
const SMALLEST_RADIUS_KM: i32 = 10;
/// Une entreprise sans offre, à qui écrire de soi-même.
const NOT_AN_OFFER: &str = "recruteurs_lba";

/// Le service, l'adresse où le joindre, et la clé du serveur.
pub struct LaBonneAlternance {
    client: Client,
    address: Url,
    key: String,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    jobs: Vec<Value>,
}

impl LaBonneAlternance {
    pub fn new(key: String) -> Self {
        Self {
            client: calling::client(),
            address: Url::parse(ADDRESS).expect("the address is static and valid"),
            key,
        }
    }
}

#[async_trait]
impl OfferSource for LaBonneAlternance {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        let Some(zone) = Zone::new(criteria) else {
            return Ok(Found::default());
        };
        let trade = Trade::new(&criteria.query);
        let mut parameters = zone.parameters();
        let codes = trade.codes();
        if !codes.is_empty() {
            parameters.push(("romes", codes.join(",")));
        }
        let request = self.client.get(self.address.clone()).query(&parameters);
        let answer: Answer = calling::answer(request.bearer_auth(&self.key)).await?;
        let offers = answer
            .jobs
            .iter()
            .filter_map(|job| read(job, criteria, &zone, &trade))
            .collect();
        Ok(Found {
            offers: arrange(offers),
            truncated: answer.jobs.len() >= PER_SOURCE,
            partial: false,
        })
    }
}

/// Où chercher : autour d'une ou plusieurs communes, ou partout.
struct Zone {
    centers: Vec<&'static Town>,
    radius_km: i32,
    /// Départements demandés, à la place d'un point.
    departments: Vec<&'static str>,
    remote: bool,
}

impl Zone {
    /// `None` si le service ne peut pas chercher là : une ville que personne ne connaît.
    fn new(criteria: &JobCriteria) -> Option<Self> {
        Some(match Place::new(criteria) {
            Place::Around(area) => Self {
                centers: vec![area.center],
                radius_km: area.radius_km,
                departments: Vec::new(),
                remote: false,
            },
            Place::Named(named) => {
                let centers: Vec<&Town> = named
                    .towns()
                    .iter()
                    .filter_map(|town| towns::designated(town))
                    .collect();
                if centers.is_empty() && !named.towns().is_empty() {
                    return None;
                }
                let of_towns = centers.iter().map(|town| town.department.code);
                let overseas = named
                    .countries()
                    .iter()
                    .filter_map(|code| towns::overseas(code));
                let mut departments: Vec<&str> = of_towns.chain(overseas).collect();
                departments.sort_unstable();
                departments.dedup();
                Self {
                    centers,
                    radius_km: DEFAULT_RADIUS_KM,
                    departments,
                    remote: named.is_remote(),
                }
            }
        })
    }

    fn parameters(&self) -> Vec<(&'static str, String)> {
        match &self.centers[..] {
            [center] => {
                let (latitude, longitude) = center.position();
                vec![
                    ("latitude", latitude.to_string()),
                    ("longitude", longitude.to_string()),
                    ("radius", self.radius_km.max(SMALLEST_RADIUS_KM).to_string()),
                ]
            }
            _ => {
                let departments = self.departments.iter();
                departments
                    .map(|code| ("departements", (*code).to_owned()))
                    .collect()
            }
        }
    }

    /// Distance entre la recherche et un poste, situé par sa commune ou, à défaut, par
    /// ses coordonnées. `None` s'il est trop loin.
    fn distance(&self, town: Option<&'static Town>, point: Option<(f64, f64)>) -> Option<i32> {
        let from = |center: &'static Town| match (town, point) {
            (Some(town), _) => towns::is_within(center, town, self.radius_km),
            (None, Some(point)) => {
                let distance = towns::distance_km(center.position(), point).round() as i32;
                (distance <= self.radius_km).then_some(distance)
            }
            (None, None) => None,
        };
        self.centers.iter().filter_map(|center| from(center)).min()
    }
}

/// Ce que la personne cherche : un domaine, ou un métier.
enum Trade {
    /// Codes de métier du domaine, et ses mots.
    Domain {
        codes: Vec<&'static str>,
        words: Vec<&'static str>,
    },
    Words(Words),
}

impl Trade {
    fn new(query: &str) -> Self {
        let domains = domains::read(query);
        if domains.is_empty() {
            return Self::Words(Words::new(query, Some(ContractType::Apprenticeship)));
        }
        let starts: Vec<&str> = domains.iter().flat_map(|d| d.romes).copied().collect();
        Self::Domain {
            codes: trades::codes_under(&starts),
            words: domains
                .iter()
                .flat_map(|domain| domain.words)
                .copied()
                .collect(),
        }
    }

    /// Codes à demander. Aucun si le répertoire ne connaît pas ces mots : le service
    /// donne alors toutes ses offres, et l'intitulé fait le tri.
    fn codes(&self) -> Vec<&'static str> {
        let codes = match self {
            Self::Domain { codes, .. } => codes.clone(),
            Self::Words(words) => match trades::codes_with(words.roots()) {
                codes if codes.is_empty() => trades::codes_with(words.telling()),
                codes => codes,
            },
        };
        let mut codes = trades::with_parents(&codes);
        codes.truncate(MAX_CODES);
        codes
    }

    /// Vrai si l'offre répond à la recherche, faux si elle s'en approche, `None` si elle
    /// n'a rien à voir.
    fn answers(&self, title: &str, codes: &[&str]) -> Option<bool> {
        match self {
            Self::Domain {
                codes: known,
                words,
            } => {
                let title = title_words(title);
                let said = words.iter().any(|word| title_words(word).is_subset(&title));
                (said || codes.iter().any(|code| known.contains(code))).then_some(true)
            }
            Self::Words(words) => words.close_to(title).then(|| words.all_in(title)),
        }
    }
}

/// Offre telle que Hublot la garde. `None` si elle ne répond pas à la recherche.
fn read(job: &Value, criteria: &JobCriteria, zone: &Zone, trade: &Trade) -> Option<FoundOffer> {
    let at = |path: &str| job.pointer(path);
    let text = |path: &str| {
        at(path)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    let date = |path: &str| OffsetDateTime::parse(text(path)?, &Rfc3339).ok();
    let list = |path: &str| -> Vec<&str> {
        let items = at(path).and_then(Value::as_array).into_iter().flatten();
        items.filter_map(Value::as_str).collect()
    };

    let partner = text("/identifier/partner_label").unwrap_or_default();
    let now = OffsetDateTime::now_utc();
    let is_over = text("/offer/status").is_some_and(|status| status != "Active")
        || date("/offer/publication/expiration").is_some_and(|end| end < now);
    if partner == NOT_AN_OFFER || is_over {
        return None;
    }
    let site = sites::partner(partner);
    if !sites::wanted(&criteria.sites, site.key) {
        return None;
    }
    // Le service ne sait pas chercher par date. Une offre sans date reste quand la
    // personne accepte le mois entier.
    let posted_on =
        date("/offer/publication/creation").map(|at| at.to_offset(UtcOffset::UTC).date());
    let days = criteria.posted_within_days;
    let oldest = now
        .date()
        .checked_sub(SignedDuration::days(i64::from(days.unsigned_abs())));
    if posted_on.map_or(days < 30, |day| Some(day) < oldest) {
        return None;
    }
    let title = reading::title(text("/offer/title")?, SHORT_TEXT_MAX);
    let exact = trade.answers(&title, &list("/offer/rome_codes"))?;
    let remote_policy = match text("/contract/remote") {
        Some("remote") => Some(RemotePolicy::Remote),
        Some("hybrid") => Some(RemotePolicy::Hybrid),
        Some("onsite") => Some(RemotePolicy::Onsite),
        _ => None,
    };
    if title.is_empty() || (zone.remote && remote_policy != Some(RemotePolicy::Remote)) {
        return None;
    }

    let address = text("/workplace/location/address").unwrap_or_default();
    let city = city(address);
    let town = towns::of_offer(
        &city,
        Whereabouts {
            location: address,
            countries: &[],
            text: "",
        },
    );
    // Longitude, puis latitude.
    let point = at("/workplace/location/geopoint/coordinates")
        .and_then(|point| Some((point.get(1)?.as_f64()?, point.get(0)?.as_f64()?)));
    let distance_km = if zone.centers.is_empty() {
        None
    } else {
        Some(zone.distance(town, point)?)
    };

    let id = text("/identifier/id").or(text("/identifier/partner_job_id"))?;
    let company = [
        "/workplace/name",
        "/workplace/brand",
        "/workplace/legal_name",
    ]
    .iter()
    .find_map(|path| text(path));
    Some(FoundOffer {
        external_id: format!("lba-{id}"),
        company: company.map_or_else(
            || "Employeur non précisé".to_owned(),
            |name| reading::company(name, SHORT_TEXT_MAX),
        ),
        location: town
            .map(|town| town.city().name.to_owned())
            .or_else(|| (!city.is_empty()).then(|| reading::line(&city, SHORT_TEXT_MAX))),
        // Autour de plusieurs villes, « à 12 km » ne dirait pas de laquelle.
        distance_km: distance_km.filter(|_| criteria.town_code.is_some()),
        contract_type: Some(ContractType::Apprenticeship),
        remote_policy,
        salary: None,
        site: site.name,
        site_key: site.key,
        source: site.source,
        url: calling::link(text("/apply/url")?)?,
        text: advert(
            text("/offer/description").unwrap_or_default(),
            text("/offer/target_diploma/label"),
            at("/contract/duration").and_then(Value::as_u64),
            &list("/offer/to_be_acquired_skills"),
        ),
        posted_on,
        exact,
        title,
    })
}

/// Ville d'une adresse : « 20 avenue de Ségur 75007 PARIS » ou, pour France Travail,
/// « 38 - GRENOBLE ».
fn city(address: &str) -> String {
    let words: Vec<&str> = address
        .split([' ', ','])
        .filter(|word| !word.is_empty())
        .collect();
    let is_number = |word: &str, lengths: &[usize]| {
        lengths.contains(&word.len()) && word.bytes().all(|c| c.is_ascii_digit())
    };
    let after = match words.iter().rposition(|word| is_number(word, &[5])) {
        Some(code) => &words[code + 1..],
        None if words.len() > 2 && words[1] == "-" => &words[2..],
        None => {
            return address
                .rsplit(',')
                .next()
                .unwrap_or_default()
                .trim()
                .to_owned();
        }
    };
    let end = after
        .iter()
        .position(|word| word.eq_ignore_ascii_case("cedex"));
    after[..end.unwrap_or(after.len())].join(" ")
}

/// Texte de l'annonce, avec ce que le service donne à part : le diplôme, la durée et ce
/// que l'on apprend.
fn advert(
    description: &str,
    diploma: Option<&str>,
    months: Option<u64>,
    skills: &[&str],
) -> String {
    let mut parts = vec![reading::body(description, OFFER_TEXT_MAX)];
    let mut facts: Vec<String> = Vec::new();
    facts.extend(diploma.map(|label| format!("Diplôme préparé : {label}.")));
    facts.extend(months.map(|months| format!("Durée du contrat : {months} mois.")));
    parts.push(facts.join("\n"));
    if !skills.is_empty() {
        parts.push(format!("Ce que vous apprendrez\n- {}", skills.join("\n- ")));
    }
    parts.retain(|part| !part.is_empty());
    reading::shorten(&parts.join("\n\n"), OFFER_TEXT_MAX)
}

/// Le service habituel et, pour une alternance, La bonne alternance en même temps.
pub struct WithApprenticeships<S> {
    pub usual: S,
    pub apprenticeships: LaBonneAlternance,
}

#[async_trait]
impl<S: OfferSource> OfferSource for WithApprenticeships<S> {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        if criteria.contract_type != Some(ContractType::Apprenticeship) {
            return self.usual.search(criteria).await;
        }
        // Seule La bonne alternance est choisie : elle seule peut répondre, ou tomber.
        if sites::parameters(&criteria.sites).is_none() {
            return self.apprenticeships.search(criteria).await;
        }
        let answers = tokio::join!(
            self.usual.search(criteria),
            self.apprenticeships.search(criteria)
        );
        match answers {
            (Ok(usual), Ok(more)) => Ok(together(usual, more)),
            (Ok(found), Err(err)) | (Err(err), Ok(found)) => {
                tracing::warn!(error = %err, "one of the job services failed");
                Ok(Found {
                    partial: true,
                    ..found
                })
            }
            (Err(err), Err(other)) => Err(SourceError(format!("{err}, then {other}"))),
        }
    }
}

/// Les offres des deux services. Un poste vu des deux côtés n'apparaît qu'une fois, avec
/// ce qu'en dit le service habituel : lui seul lit le salaire.
fn together(usual: Found, more: Found) -> Found {
    // « Voiron et 3 autres villes » commence par la même commune.
    let town = |offer: &FoundOffer| {
        let label = offer.location.as_deref().unwrap_or_default();
        plain_words(label.split(" et ").next().unwrap_or_default())
    };
    let is_known = |offer: &FoundOffer| {
        usual.offers.iter().any(|other| {
            town(other) == town(offer) && other.identity().is_same_posting(&offer.identity())
        })
    };
    let more_offers: Vec<FoundOffer> = more
        .offers
        .into_iter()
        .filter(|offer| !is_known(offer))
        .collect();
    Found {
        truncated: usual.truncated || more.truncated,
        partial: usual.partial || more.partial,
        offers: arrange(usual.offers.into_iter().chain(more_offers).collect()),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::Receiver;

    use serde_json::json;

    use super::*;
    use crate::domain::enums::JobSite;
    use crate::job_search::calling::fake;

    fn service(answers: Vec<(&'static str, String)>) -> (LaBonneAlternance, Receiver<String>) {
        let (client, address, requests) = fake::service(answers);
        let key = "the-server-key".to_owned();
        (
            LaBonneAlternance {
                client,
                address,
                key,
            },
            requests,
        )
    }

    /// Offre écrite comme dans la documentation du service.
    fn job(id: &str, title: &str) -> Value {
        json!({
            "identifier": { "id": id, "partner_job_id": "x", "partner_label": "offres_emploi_lba" },
            "workplace": {
                "name": "Acme", "description": null, "website": null, "siret": "13002526500013",
                "location": {
                    "address": "12 RUE DE LA REPUBLIQUE 35500 VITRE",
                    "geopoint": { "type": "Point", "coordinates": [-1.2, 48.12] }
                },
                "brand": null, "legal_name": "ACME SAS", "size": "10-19",
                "domain": { "idcc": 1979, "opco": "ATLAS", "naf": null }
            },
            "apply": { "url": format!("https://labonnealternance.example/{id}"), "recipient_id": null },
            "contract": {
                "start": "2027-01-04T00:00:00.000Z", "duration": 12, "type": ["Apprentissage"],
                "remote": "hybrid", "start_type": "precise_date", "start_is_flexible": true
            },
            "offer": {
                "title": title, "desired_skills": [], "access_conditions": [],
                "to_be_acquired_skills": ["Suivre les comptes clients"],
                "opening_count": 1, "rome_codes": ["M1213"],
                "publication": { "creation": yesterday(), "expiration": null },
                "description": "Vous tiendrez les comptes.", "status": "Active",
                "target_diploma": { "european": "6", "label": "Licence" }
            },
            "is_delegated": false
        })
    }

    fn yesterday() -> String {
        (OffsetDateTime::now_utc() - SignedDuration::days(1))
            .format(&Rfc3339)
            .unwrap()
    }

    fn answer(jobs: &[Value]) -> (&'static str, String) {
        let body = json!({ "jobs": jobs, "recruiters": [{ "identifier": { "id": "r" } }], "warnings": [] });
        ("200 OK", body.to_string())
    }

    fn criteria(query: &str) -> JobCriteria {
        JobCriteria {
            query: query.to_owned(),
            place: Some("Rennes".to_owned()),
            town_code: Some("35238".to_owned()),
            radius_km: Some(50),
            contract_type: Some(ContractType::Apprenticeship),
            posted_within_days: 30,
            sites: Vec::new(),
        }
    }

    /// Place d'un texte libre, sans commune.
    fn elsewhere(query: &str, place: Option<&str>) -> JobCriteria {
        JobCriteria {
            place: place.map(str::to_owned),
            town_code: None,
            radius_km: None,
            ..criteria(query)
        }
    }

    fn ids(found: &Found) -> Vec<&str> {
        found
            .offers
            .iter()
            .map(|offer| offer.external_id.as_str())
            .collect()
    }

    #[tokio::test]
    async fn an_offer_is_asked_by_trade_and_read_like_the_others() {
        let (service, requests) = service(vec![answer(&[job(
            "1",
            "Assistant / Assistante comptable",
        )])]);
        let found = service
            .search(&criteria("Assistant comptable"))
            .await
            .unwrap();
        let offer = &found.offers[0];
        assert_eq!(offer.external_id, "lba-1");
        assert_eq!(
            (offer.location.as_deref(), offer.distance_km),
            (Some("Vitré"), Some(36))
        );
        assert_eq!(offer.contract_type, Some(ContractType::Apprenticeship));
        assert_eq!(offer.remote_policy, Some(RemotePolicy::Hybrid));
        assert_eq!(
            (offer.site.as_str(), offer.site_key),
            ("La bonne alternance", JobSite::LaBonneAlternance)
        );
        assert_eq!(
            offer.text,
            "Vous tiendrez les comptes.\n\nDiplôme préparé : Licence.\nDurée du contrat : 12 mois.\n\n\
             Ce que vous apprendrez\n- Suivre les comptes clients"
        );
        assert!(offer.exact);

        let request = requests.recv().unwrap();
        for part in [
            "latitude=48.1",
            "longitude=-1.6",
            "radius=50",
            "romes=M1203%2CM1213",
        ] {
            assert!(request.contains(part), "{part} in {request}");
        }
        assert!(request.contains("authorization: Bearer the-server-key"));
    }

    #[tokio::test]
    async fn a_domain_keeps_its_trades_and_its_words() {
        let with_codes = |id: &str, title: &str, codes: &[&str]| {
            let mut job = job(id, title);
            job["offer"]["rome_codes"] = json!(codes);
            job["workplace"]["name"] = json!(id);
            job
        };
        let (service, requests) = service(vec![answer(&[
            with_codes("code", "Collaborateur de cabinet", &["M1213"]),
            with_codes("titre", "Alternant comptabilité", &["M1607"]),
            with_codes("autre", "Assistant de gestion", &["M1607"]),
        ])]);
        let found = service.search(&criteria("Comptabilité")).await.unwrap();
        let mut kept = ids(&found);
        kept.sort_unstable();
        assert_eq!(kept, ["lba-code", "lba-titre"]);
        assert!(found.offers.iter().all(|offer| offer.exact));
        // Les codes plus larges sont demandés aussi.
        assert!(
            requests
                .recv()
                .unwrap()
                .contains("romes=M1202%2CM1203%2CM1206%2C")
        );
    }

    #[tokio::test]
    async fn what_does_not_fit_is_left_out_and_what_is_odd_is_read() {
        let with = |id: &str, path: &str, value: Value| {
            let mut job = job(id, "Assistant comptable");
            *job.pointer_mut(path).unwrap() = value;
            job["workplace"]["name"] = json!(id);
            job
        };
        let old = (OffsetDateTime::now_utc() - SignedDuration::days(40))
            .format(&Rfc3339)
            .unwrap();
        let mut france_travail = with("x", "/identifier/id", Value::Null);
        france_travail["identifier"]["partner_job_id"] = json!("198XYZ");
        france_travail["identifier"]["partner_label"] = json!("France Travail");
        france_travail["workplace"]["location"]["address"] = json!("35 - RENNES");
        france_travail["workplace"]["name"] = Value::Null;
        france_travail["workplace"]["legal_name"] = Value::Null;
        let (service, _requests) = service(vec![answer(&[
            with(
                "entreprise",
                "/identifier/partner_label",
                json!("recruteurs_lba"),
            ),
            with("pourvue", "/offer/status", json!("Filled")),
            with(
                "expiree",
                "/offer/publication/expiration",
                json!(yesterday()),
            ),
            with("ancienne", "/offer/publication/creation", json!(old)),
            with("autre-metier", "/offer/title", json!("Boulanger")),
            with(
                "trop-loin",
                "/workplace/location/address",
                json!("1 rue X 69003 LYON CEDEX 03"),
            ),
            with("lien-douteux", "/apply/url", json!("javascript:alert(1)")),
            with("sans-titre", "/offer/title", json!(12)),
            json!("illisible"),
            // Lues malgré tout.
            with("sans-date", "/offer/publication", json!([])),
            with("types", "/contract", json!("Apprentissage")),
            with(
                "sans-ville",
                "/workplace/location/address",
                json!("ZA des Iles"),
            ),
            france_travail,
        ])]);
        let found = service
            .search(&criteria("Assistant comptable"))
            .await
            .unwrap();
        let mut kept = ids(&found);
        kept.sort_unstable();
        assert_eq!(
            kept,
            ["lba-198XYZ", "lba-sans-date", "lba-sans-ville", "lba-types"]
        );
        let of = |id: &str| {
            found
                .offers
                .iter()
                .find(|offer| offer.external_id == id)
                .unwrap()
        };
        assert_eq!(of("lba-198XYZ").location.as_deref(), Some("Rennes"));
        assert_eq!(of("lba-198XYZ").company, "Employeur non précisé");
        // Située par ses coordonnées.
        assert_eq!(of("lba-sans-ville").distance_km, Some(36));
    }

    #[test]
    fn the_town_is_read_in_the_address() {
        for (address, expected) in [
            ("20 AVENUE DE SEGUR 75007 PARIS", "PARIS"),
            ("1 rue X, 69003 Lyon CEDEX 03", "Lyon"),
            ("38 - GRENOBLE", "GRENOBLE"),
            ("75 - Paris 11e Arrondissement", "Paris 11e Arrondissement"),
            ("Zone industrielle, Vitré", "Vitré"),
            ("", ""),
        ] {
            assert_eq!(city(address), expected);
        }
    }

    #[test]
    fn a_free_text_becomes_departments() {
        let ask = |place: Option<&str>| Zone::new(&elsewhere("dev", place)).map(|z| z.parameters());
        let codes = |codes: &[&str]| -> Option<Vec<(&'static str, String)>> {
            Some(
                codes
                    .iter()
                    .map(|code| ("departements", (*code).to_owned()))
                    .collect(),
            )
        };
        assert_eq!(ask(None), codes(&[]), "the whole country");
        assert_eq!(ask(Some("Bretagne")), codes(&["22", "29", "35", "56"]));
        assert_eq!(ask(Some("Rennes ou Brest")), codes(&["29", "35"]));
        assert_eq!(ask(Some("La Réunion")), codes(&["974"]));
        assert_eq!(ask(Some("Nulle-Part")), None);
        assert!(
            Zone::new(&elsewhere("dev", Some("télétravail")))
                .unwrap()
                .remote
        );
    }

    /// Service habituel réduit à une réponse.
    struct Usual(Result<Found, &'static str>);

    #[async_trait]
    impl OfferSource for Usual {
        async fn search(&self, _criteria: &JobCriteria) -> Result<Found, SourceError> {
            self.0
                .clone()
                .map_err(|reason| SourceError(reason.to_owned()))
        }
    }

    fn usual_offer(title: &str) -> FoundOffer {
        FoundOffer {
            external_id: "freehire".to_owned(),
            title: title.to_owned(),
            company: "Acme".to_owned(),
            location: Some("Vitré et une autre ville".to_owned()),
            distance_km: Some(36),
            contract_type: Some(ContractType::Apprenticeship),
            remote_policy: None,
            salary: Some("1 200 € par mois".to_owned()),
            site: "HelloWork".to_owned(),
            site_key: JobSite::HelloWork,
            source: crate::domain::enums::ApplicationSource::Other,
            url: "https://example.com/1".to_owned(),
            text: String::new(),
            posted_on: None,
            exact: true,
        }
    }

    fn both(
        usual: Result<Found, &'static str>,
        more: (&'static str, String),
    ) -> WithApprenticeships<Usual> {
        let (apprenticeships, _requests) = service(vec![more]);
        WithApprenticeships {
            usual: Usual(usual),
            apprenticeships,
        }
    }

    #[tokio::test]
    async fn the_same_job_seen_on_both_sides_is_shown_once() {
        let usual = Found {
            offers: vec![usual_offer("Assistant comptable H/F")],
            ..Found::default()
        };
        let more = answer(&[
            job("1", "Assistant comptable"),
            job("2", "Assistante comptable et paie"),
        ]);
        let found = both(Ok(usual), more)
            .search(&criteria("Assistant comptable"))
            .await
            .unwrap();
        let mut kept = ids(&found);
        kept.sort_unstable();
        assert_eq!(kept, ["freehire", "lba-2"]);
        assert!(!found.partial);
    }

    #[tokio::test]
    async fn one_service_out_of_two_is_enough() {
        let usual = || Found {
            offers: vec![usual_offer("Assistant comptable")],
            ..Found::default()
        };
        let down = || ("503 Service Unavailable", String::new());
        let search = criteria("Assistant comptable");
        let found = both(Ok(usual()), down()).search(&search).await.unwrap();
        assert_eq!((ids(&found), found.partial), (vec!["freehire"], true));
        let found = both(Err("down"), answer(&[job("1", "Assistant comptable")]))
            .search(&search)
            .await;
        let found = found.unwrap();
        assert_eq!((ids(&found), found.partial), (vec!["lba-1"], true));
        let err = both(Err("down"), down()).search(&search).await.unwrap_err();
        assert_eq!(
            err.to_string(),
            "down, then the service answered 503 Service Unavailable"
        );

        // Seule La bonne alternance est choisie : sa panne est une vraie panne.
        let search = JobCriteria {
            sites: vec![JobSite::LaBonneAlternance],
            ..search
        };
        assert!(
            both(Ok(Found::default()), down())
                .search(&search)
                .await
                .is_err()
        );
        // Un autre contrat ne l'interroge pas : elle n'aurait pas de réponse.
        let search = JobCriteria {
            contract_type: Some(ContractType::Cdi),
            sites: Vec::new(),
            ..search
        };
        let (apprenticeships, _requests) = service(Vec::new());
        let both = WithApprenticeships {
            usual: Usual(Ok(usual())),
            apprenticeships,
        };
        assert_eq!(ids(&both.search(&search).await.unwrap()), ["freehire"]);
    }
}
