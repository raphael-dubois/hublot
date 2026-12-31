//! freehire (<https://freehire.me/docs/api.md>) : il rassemble les offres des
//! sites d'emploi et des sites d'employeurs, sans clé.
//!
//! Ses conditions réservent l'usage gratuit à sa propre recherche. Montrer ses
//! offres à d'autres personnes, payant ou non, demande un forfait : voir
//! `JOB_SEARCH_ACCESS`.

use async_trait::async_trait;
use reqwest::{Client, Url};
use serde::Deserialize;
use time::{OffsetDateTime, UtcOffset};

use crate::domain::enums::{ContractType, RemotePolicy};
use crate::domain::job_search::{JobCriteria, OFFER_TEXT_MAX};
use crate::domain::validate::SHORT_TEXT_MAX;
use crate::job_search::domains::{self, Domain};
use crate::job_search::place::Place;
use crate::job_search::reading::{self, Salary};
use crate::job_search::towns::Whereabouts;
use crate::job_search::words::{self, Words};
use crate::job_search::{
    Found, FoundOffer, OfferSource, SourceError, arrange, calling, contract, sites,
};

const ADDRESS: &str = "https://freehire.me/api/v1/agent/jobs/search";
/// Offres demandées d'un coup : le maximum du service.
const PAGE: usize = 100;
/// En dessous, des offres proches aident la personne.
const ENOUGH: usize = 25;
/// Offres proches gardées : les premières que le service juge utiles.
const MAX_CLOSE: usize = 40;
/// Possibilités que le service accepte dans une demande, séparées par `OR`.
const MAX_ALTERNATIVES: usize = 5;
/// Sites suisses : le service prend le canton de Fribourg, « FR », pour la France.
const SWISS_SITES: &[&str] = &["jobroom", "jobsch"];

type Parameters = Vec<(&'static str, String)>;

/// Le service, et l'adresse où le joindre.
pub struct Freehire {
    client: Client,
    address: Url,
}

/// Ce que la personne cherche, prêt à être demandé puis vérifié.
struct Search {
    criteria: JobCriteria,
    place: Place,
    sites: Parameters,
}

impl Search {
    /// Demande complète : ce qui lui est propre, puis la date, le lieu et les sites.
    fn parameters(&self, own: Parameters) -> Parameters {
        let common = [
            (
                "posted_within_days",
                self.criteria.posted_within_days.to_string(),
            ),
            ("limit", PAGE.to_string()),
            ("description_format", "text".to_owned()),
        ];
        let asked = own.into_iter().filter(|(_, value)| !value.is_empty());
        asked
            .chain(common)
            .chain(self.place.parameters())
            .chain(self.sites.clone())
            .collect()
    }

    fn read(&self, ads: Vec<Ad>) -> impl Iterator<Item = FoundOffer> {
        ads.into_iter()
            .filter_map(|ad| ad.read(&self.criteria, &self.place))
    }
}

impl Freehire {
    pub fn new() -> Self {
        Self {
            client: calling::client(),
            address: Url::parse(ADDRESS).expect("the address is static and valid"),
        }
    }

    /// Une page d'offres, et leur nombre total chez le service.
    async fn ask(&self, parameters: Parameters) -> Result<(Vec<Ad>, usize), SourceError> {
        let request = self.client.get(self.address.clone()).query(&parameters);
        let page: Page = calling::answer(request).await?;
        // Une annonce illisible n'empêche pas de lire les autres.
        let ads = page
            .data
            .into_iter()
            .filter_map(|ad| serde_json::from_value(ad).ok())
            .collect();
        Ok((ads, page.meta.total))
    }

    /// Un métier : les offres dont l'intitulé contient tous les mots. S'il y en a peu,
    /// une seconde demande ajoute les offres proches.
    async fn by_title(&self, search: &Search) -> Result<Found, SourceError> {
        let words = Words::new(&search.criteria.query, search.criteria.contract_type);
        let read = |ads: Vec<Ad>| -> Vec<FoundOffer> {
            search
                .read(ads)
                .filter(|offer| words.close_to(&offer.title))
                .map(|offer| FoundOffer {
                    exact: words.all_in(&offer.title),
                    ..offer
                })
                .collect()
        };
        let exact = search.parameters(vec![("q", words.exact()), newest_first()]);
        let (ads, total) = self.ask(exact).await?;
        let mut offers = read(ads);
        let mut partial = false;
        if offers.iter().filter(|offer| offer.exact).count() < ENOUGH
            && let Some(wider) = words.wider()
        {
            match self.ask(search.parameters(vec![("q", wider)])).await {
                Ok((ads, _)) => offers.extend(read(ads).into_iter().take(MAX_CLOSE)),
                // Les offres exactes suffisent à répondre.
                Err(err) => {
                    tracing::warn!(error = %err, "the wider job search failed");
                    partial = true;
                }
            }
        }
        Ok(Found {
            offers: arrange(offers),
            truncated: total > PAGE,
            partial,
        })
    }

    /// Un domaine : les offres que le service y range, et celles dont l'intitulé
    /// contient un de ses mots. Toutes répondent à la recherche.
    async fn by_domain(&self, search: &Search, domains: &[&Domain]) -> Result<Found, SourceError> {
        let contract = search.criteria.contract_type;
        let categories: Vec<&str> = domains.iter().flat_map(|d| d.categories).copied().collect();
        let words = domains.iter().flat_map(|domain| domain.words);
        let titles: Vec<String> = words
            .take(MAX_ALTERNATIVES)
            .map(|word| words::in_title(word, None))
            .collect();
        // Le contrat ne tient pas avec les mots, cinq possibilités au plus : le service
        // donne son genre, et Hublot ne garde que les offres dont il l'a lu.
        let kind = match contract {
            Some(ContractType::Apprenticeship | ContractType::Internship) => "internship",
            _ => "",
        };
        let is_sure = |offer: &FoundOffer| match contract {
            None | Some(ContractType::Cdi) => true,
            wanted => offer.contract_type == wanted,
        };

        let by_category = async {
            if categories.is_empty() {
                return Ok((Vec::new(), 0));
            }
            let own = vec![
                ("category", categories.join(",")),
                ("q", words::in_title("", contract)),
                newest_first(),
            ];
            self.ask(search.parameters(own)).await
        };
        let own = vec![
            ("q", titles.join(" OR ")),
            ("employment_type", kind.to_owned()),
            newest_first(),
        ];
        let (by_category, by_title) = tokio::join!(by_category, self.ask(search.parameters(own)));

        let mut found = Found::default();
        match by_category {
            Ok((ads, total)) => {
                found.offers.extend(search.read(ads));
                found.truncated = total > PAGE;
            }
            // Une demande sur deux suffit à répondre.
            Err(err) if by_title.is_err() => return Err(err),
            Err(err) => {
                tracing::warn!(error = %err, "the job search by category failed");
                found.partial = true;
            }
        }
        match by_title {
            Ok((ads, total)) => {
                found.offers.extend(search.read(ads).filter(is_sure));
                found.truncated |= total > PAGE;
            }
            Err(err) if categories.is_empty() => return Err(err),
            Err(err) => {
                tracing::warn!(error = %err, "the job search by title failed");
                found.partial = true;
            }
        }
        found.offers = arrange(found.offers);
        Ok(found)
    }
}

fn newest_first() -> (&'static str, String) {
    ("sort", "posted_at".to_owned())
}

impl Default for Freehire {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl OfferSource for Freehire {
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        let Some(sites) = sites::parameters(&criteria.sites) else {
            return Ok(Found::default());
        };
        // « Alternance en informatique » dit aussi le contrat.
        let named = contract::named(&criteria.query);
        let search = Search {
            place: Place::new(criteria),
            criteria: JobCriteria {
                contract_type: criteria.contract_type.or(named),
                ..criteria.clone()
            },
            sites,
        };
        let domains = domains::read(&criteria.query);
        if domains.is_empty() {
            self.by_title(&search).await
        } else {
            self.by_domain(&search, &domains).await
        }
    }
}

#[derive(Deserialize)]
struct Page {
    data: Vec<serde_json::Value>,
    #[serde(default)]
    meta: Meta,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Meta {
    total: usize,
}

/// Annonce, telle que le service l'écrit. Seul ce que Hublot utilise est lu.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Ad {
    public_slug: String,
    source: String,
    source_type: String,
    apply_url: Option<String>,
    /// Lien d'origine : seulement pour les sites qui l'exigent, comme Adzuna.
    url: Option<String>,
    title: String,
    company: String,
    location: Option<String>,
    description: Option<String>,
    countries: Option<Vec<String>>,
    cities: Option<Vec<String>>,
    work_mode: Option<String>,
    #[serde(with = "time::serde::rfc3339::option")]
    posted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    closed_at: Option<OffsetDateTime>,
    enrichment: Option<Enrichment>,
}

/// Ce que le service a compris du texte.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Enrichment {
    salary_min: Option<f64>,
    salary_max: Option<f64>,
    salary_currency: Option<String>,
    salary_period: Option<String>,
}

impl Ad {
    /// Offre telle que Hublot la garde. `None` si elle ne répond pas à la
    /// recherche : fermée, hors de France, trop loin ou d'un autre contrat.
    fn read(self, criteria: &JobCriteria, place: &Place) -> Option<FoundOffer> {
        let title = reading::title(&self.title, SHORT_TEXT_MAX);
        let company = reading::company(&self.company, SHORT_TEXT_MAX);
        let text = reading::body(
            self.description.as_deref().unwrap_or_default(),
            OFFER_TEXT_MAX,
        );
        let unusable = [&self.public_slug, &title, &company]
            .iter()
            .any(|value| value.is_empty());
        if unusable || self.closed_at.is_some() || SWISS_SITES.contains(&self.source.as_str()) {
            return None;
        }
        let site = sites::read(&self.source, &self.source_type);
        if !sites::wanted(&criteria.sites, site.key) {
            return None;
        }
        let contract_type = contract::read(&title, &text, criteria.contract_type);
        // Un contrat inconnu reste : la personne le lira dans le texte.
        if let (Some(wanted), Some(read)) = (criteria.contract_type, contract_type)
            && wanted != read
        {
            return None;
        }
        let spot = place.spot(
            &self.cities.unwrap_or_default(),
            Whereabouts {
                location: self.location.as_deref().unwrap_or_default(),
                countries: &self.countries.unwrap_or_default(),
                text: &text,
            },
        )?;
        let enrichment = self.enrichment.unwrap_or_default();
        let salary = Salary {
            min: enrichment.salary_min,
            max: enrichment.salary_max,
            currency: enrichment.salary_currency.as_deref().unwrap_or_default(),
            period: enrichment.salary_period.as_deref().unwrap_or_default(),
        };
        Some(FoundOffer {
            exact: true,
            contract_type,
            remote_policy: match self.work_mode.as_deref() {
                Some("remote") => Some(RemotePolicy::Remote),
                Some("hybrid") => Some(RemotePolicy::Hybrid),
                Some("onsite") => Some(RemotePolicy::Onsite),
                _ => None,
            },
            salary: salary.label(),
            location: spot
                .label
                .map(|label| reading::shorten(&label, SHORT_TEXT_MAX)),
            distance_km: spot.distance_km,
            url: address(&[self.apply_url, self.url], &self.public_slug)?,
            posted_on: self.posted_at.map(|at| at.to_offset(UtcOffset::UTC).date()),
            external_id: self.public_slug,
            title,
            company,
            site: site.name,
            site_key: site.key,
            source: site.source,
            text,
        })
    }
}

/// Adresse à ouvrir : la première qui mène au site de l'annonce, sinon sa page
/// chez freehire.
fn address(known: &[Option<String>], slug: &str) -> Option<String> {
    known
        .iter()
        .flatten()
        .find_map(|url| calling::link(url))
        .or_else(|| calling::link(&format!("https://freehire.me/jobs/{slug}")))
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::Receiver;
    use std::time::Duration;

    use serde_json::{Value, json};
    use time::{Date, Month};

    use super::*;
    use crate::domain::enums::{ApplicationSource, JobSite};
    use crate::job_search::calling::fake;

    /// Faux service qui donne ces réponses l'une après l'autre.
    fn service(answers: Vec<(&'static str, String)>) -> (Freehire, Receiver<String>) {
        let (client, address, requests) = fake::service(answers);
        (Freehire { client, address }, requests)
    }

    fn ad(slug: &str, title: &str) -> Value {
        json!({
            "public_slug": slug, "source": "hellowork", "source_type": "aggregator",
            "apply_url": format!("https://freehire.me/api/v1/go/{slug}?src=web"),
            "title": title, "company": "Acme", "location": "Villeurbanne, France",
            "cities": ["Villeurbanne"], "countries": ["fr"],
            "description": format!("*Le poste*\n\n* Coder en Rust.\n\nCDI, {slug}."),
            "work_mode": "hybrid", "posted_at": "2026-12-20T08:00:00Z", "closed_at": null,
            "enrichment": { "salary_min": 40000, "salary_max": 45000, "salary_currency": "EUR",
                            "salary_period": "year", "seniority": "senior" }
        })
    }

    /// Nom des paramètres d'une demande, et leur valeur en clair.
    fn asked(request: &str) -> std::collections::HashMap<String, String> {
        let line = request.lines().next().unwrap();
        let path = line.split(' ').nth(1).unwrap();
        let url = Url::parse(&format!("http://service{path}")).unwrap();
        url.query_pairs().into_owned().collect()
    }

    fn page(ads: &[Value]) -> (&'static str, String) {
        let meta = json!({ "total": ads.len(), "limit": 100, "offset": 0 });
        ("200 OK", json!({ "data": ads, "meta": meta }).to_string())
    }

    fn criteria(contract_type: Option<ContractType>) -> JobCriteria {
        JobCriteria {
            query: "Développeur backend".to_owned(),
            place: Some("Lyon".to_owned()),
            town_code: None,
            radius_km: None,
            contract_type,
            posted_within_days: 7,
            sites: Vec::new(),
        }
    }

    fn slugs(offers: &[FoundOffer]) -> Vec<&str> {
        offers.iter().map(|o| o.external_id.as_str()).collect()
    }

    #[tokio::test]
    async fn few_exact_offers_are_followed_by_close_ones() {
        let (freehire, requests) = service(vec![
            page(&[ad("exacte", "🚀 Développeuse Back-end Rust")]),
            page(&[
                ad("exacte", "Développeuse Back-end Rust"),
                ad("proche", "Développeur fullstack"),
                ad("autre", "Comptable"),
            ]),
        ]);
        let found = freehire.search(&criteria(None)).await.unwrap();
        assert!(!found.truncated);
        let offers = found.offers;
        assert_eq!(slugs(&offers), ["exacte", "proche"]);
        assert_eq!(
            offers[0],
            FoundOffer {
                external_id: "exacte".to_owned(),
                title: "Développeuse Back-end Rust".to_owned(),
                company: "Acme".to_owned(),
                location: Some("Villeurbanne".to_owned()),
                distance_km: None,
                contract_type: Some(ContractType::Cdi),
                remote_policy: Some(RemotePolicy::Hybrid),
                salary: Some("40\u{202F}000 à 45\u{202F}000 € par an".to_owned()),
                site: "HelloWork".to_owned(),
                site_key: JobSite::HelloWork,
                source: ApplicationSource::Other,
                url: "https://freehire.me/api/v1/go/exacte?src=web".to_owned(),
                text: "Le poste\n\n- Coder en Rust.\n\nCDI, exacte.".to_owned(),
                posted_on: Date::from_calendar_date(2026, Month::December, 20).ok(),
                exact: true,
            }
        );
        assert!(!offers[1].exact);

        let first = requests.recv().unwrap();
        for part in [
            "q=title%3A%22d%C3%A9veloppeur+backend%22",
            "posted_within_days=7",
            "limit=100",
            "metros=Lyon+%28FR%29",
            "cities=Lyon",
            "sort=posted_at",
        ] {
            assert!(first.contains(part), "{part} in {first}");
        }
        let second = requests.recv().unwrap();
        assert!(second.contains("q=d%C3%A9veloppeur+backend&") && !second.contains("sort="));
    }

    #[tokio::test]
    async fn enough_exact_offers_need_one_request() {
        let ads: Vec<Value> = (0..ENOUGH)
            .map(|i| ad(&format!("offre-{i}"), "Développeur backend"))
            .collect();
        // Une seconde demande n'aurait pas de réponse.
        let body = json!({ "data": ads, "meta": { "total": 3722 } }).to_string();
        let (freehire, _requests) = service(vec![("200 OK", body)]);
        let found = freehire.search(&criteria(None)).await.unwrap();
        assert_eq!(found.offers.len(), ENOUGH);
        assert!(found.truncated, "the service knows more of them");
    }

    #[tokio::test]
    async fn what_does_not_fit_the_search_is_left_out() {
        let with = |slug: &str, field: &str, value: Value| {
            let mut ad = ad(slug, "Développeur backend");
            ad[field] = value;
            ad
        };
        let mut without_redirection = with("adzuna", "url", json!("https://adzuna.example/1"));
        without_redirection["apply_url"] = Value::Null;
        let (freehire, _requests) = service(vec![
            page(&[
                with("fermee", "closed_at", json!("2026-12-21T08:00:00Z")),
                with("espagne", "countries", json!(["es"])),
                with("suisse", "source", json!("jobroom")),
                with("cdd", "title", json!("Développeur backend - CDD")),
                with("sans-entreprise", "company", json!("")),
                with("illisible", "title", json!(12)),
                with("contrat-inconnu", "description", json!("Rejoignez-nous.")),
                with("lien-douteux", "apply_url", json!("javascript:alert(1)")),
                without_redirection,
            ]),
            page(&[]),
        ]);
        let offers = freehire
            .search(&criteria(Some(ContractType::Cdi)))
            .await
            .unwrap()
            .offers;
        assert_eq!(
            slugs(&offers),
            ["contrat-inconnu", "lien-douteux", "adzuna"]
        );
        assert_eq!(offers[1].url, "https://freehire.me/jobs/lien-douteux");
        assert_eq!(offers[2].url, "https://adzuna.example/1");
    }

    #[tokio::test]
    async fn only_the_chosen_sites_are_asked_and_kept() {
        let with_site = |slug: &str, source: &str, kind: &str| {
            let mut ad = ad(slug, "Développeur backend");
            ad["source"] = json!(source);
            ad["source_type"] = json!(kind);
            ad
        };
        let wanted = |sites: &[JobSite]| JobCriteria {
            sites: sites.to_vec(),
            ..criteria(None)
        };
        // « Les employeurs, ou LinkedIn » : le service ne sait pas l'écrire, Hublot
        // retire ce qui dépasse.
        let (freehire, requests) = service(vec![
            page(&[
                with_site("employeur", "greenhouse", "ats"),
                with_site("linkedin", "linkedin", "aggregator"),
                with_site("inconnu", "jobrapido", "aggregator"),
            ]),
            page(&[]),
        ]);
        let found = freehire
            .search(&wanted(&[JobSite::Linkedin, JobSite::Employer]))
            .await
            .unwrap();
        let mut kept = slugs(&found.offers);
        kept.sort_unstable();
        assert_eq!(kept, ["employeur"], "the same job is shown once");
        assert!(
            requests
                .recv()
                .unwrap()
                .contains("source_exclude=hellowork")
        );

        // Un site que le service ne connaît pas : rien ne lui est demandé.
        let (freehire, _requests) = service(Vec::new());
        let found = freehire
            .search(&wanted(&[JobSite::LaBonneAlternance]))
            .await
            .unwrap();
        assert_eq!(found, Found::default());
    }

    #[tokio::test]
    async fn the_day_of_an_offer_is_the_one_in_universal_time() {
        let mut late = ad("tard", "Développeur backend");
        late["posted_at"] = json!("2026-12-21T00:30:00.25+01:00");
        let (freehire, _requests) = service(vec![page(&[late]), page(&[])]);
        let offers = freehire.search(&criteria(None)).await.unwrap().offers;
        let day = offers[0].posted_on.unwrap();
        assert_eq!(day.to_string(), "2026-12-20");
    }

    #[tokio::test]
    async fn a_failure_never_says_what_was_searched() {
        for status in ["503 Service Unavailable", "429 Too Many Requests"] {
            let (freehire, _requests) = service(vec![(status, String::new())]);
            let err = freehire.search(&criteria(None)).await.unwrap_err();
            assert_eq!(err.to_string(), format!("the service answered {status}"));
        }
        let (freehire, _requests) = service(vec![("200 OK", "<html>".to_owned())]);
        let err = freehire.search(&criteria(None)).await.unwrap_err();
        assert!(err.to_string().starts_with("unreadable answer"), "{err}");

        // Plus personne n'écoute.
        let (freehire, _requests) = service(Vec::new());
        std::thread::sleep(Duration::from_millis(50));
        let err = freehire.search(&criteria(None)).await.unwrap_err();
        assert!(!err.to_string().contains("127.0.0.1"), "{err}");
    }

    #[tokio::test]
    async fn exact_offers_stay_when_the_wider_search_fails() {
        let (freehire, _requests) = service(vec![
            page(&[ad("exacte", "Développeur backend")]),
            ("500 Internal Server Error", String::new()),
        ]);
        let found = freehire.search(&criteria(None)).await.unwrap();
        assert_eq!(slugs(&found.offers), ["exacte"]);
        assert!(found.partial);
    }

    #[test]
    fn the_real_service_is_only_reached_over_https() {
        assert_eq!(Freehire::new().address.scheme(), "https");
    }

    fn around_grenoble(query: &str, contract_type: Option<ContractType>) -> JobCriteria {
        JobCriteria {
            query: query.to_owned(),
            place: Some("Grenoble".to_owned()),
            town_code: Some("38185".to_owned()),
            radius_km: Some(30),
            contract_type,
            posted_within_days: 30,
            sites: Vec::new(),
        }
    }

    #[tokio::test]
    async fn a_job_in_meylan_is_found_from_grenoble() {
        let mut meylan = ad("meylan", "Administrateur Systèmes & Réseaux (H/F)");
        meylan["location"] = json!("Meylan, FR");
        meylan["cities"] = json!(["Meylan"]);
        let query = "administrateur systèmes réseaux";

        // Une seconde demande cherche les offres proches : une seule exacte ne suffit pas.
        let (freehire, requests) = service(vec![page(&[meylan.clone()]), page(&[])]);
        let found = freehire.search(&around_grenoble(query, None)).await;
        let [offer] = &found.unwrap().offers[..] else {
            panic!("one offer is expected");
        };
        assert_eq!(offer.location.as_deref(), Some("Meylan"));
        assert_eq!((offer.distance_km, offer.exact), (Some(7), true));
        let asked = asked(&requests.recv().unwrap());
        assert_eq!(asked["q"], format!("title:\"{query}\""));
        assert!(asked["cities"].split(',').any(|town| town == "Meylan"));

        // Avec le filtre alternance, ce CDI n'est pas retenu.
        let wanted = Some(ContractType::Apprenticeship);
        let (freehire, _requests) = service(vec![page(&[meylan]), page(&[])]);
        let found = freehire.search(&around_grenoble(query, wanted)).await;
        assert!(found.unwrap().offers.is_empty());
    }

    #[tokio::test]
    async fn no_offer_is_further_than_the_distance_chosen() {
        let at = |slug: &str, location: &str, cities: &[&str], countries: &[&str]| {
            let mut ad = ad(slug, "Développeur backend");
            ad["company"] = json!(slug);
            ad["location"] = json!(location);
            ad["cities"] = json!(cities);
            ad["countries"] = json!(countries);
            ad
        };
        let (freehire, requests) = service(vec![
            page(&[
                at("ici", "Grenoble, FR", &["Grenoble"], &["fr"]),
                at("voisine", "Lyon", &["Lyon", "Voiron"], &["fr"]),
                at("loin", "Lyon, FR", &["Lyon"], &["fr"]),
                // Revel est en Isère, et l'ancien nom de Tallinn.
                at("tallinn", "Tallinn", &["Tallinn"], &["ee"]),
                at("nulle-part", "France", &[], &["fr"]),
            ]),
            page(&[]),
        ]);
        let search = around_grenoble("Développeur backend", None);
        let offers = freehire.search(&search).await.unwrap().offers;
        let places: Vec<(&str, Option<i32>)> = offers
            .iter()
            .map(|offer| (offer.location.as_deref().unwrap(), offer.distance_km))
            .collect();
        assert_eq!(
            places,
            [
                ("Grenoble", Some(0)),
                ("Voiron et une autre ville", Some(24))
            ]
        );
        let asked = asked(&requests.recv().unwrap());
        assert!(
            asked["cities"].starts_with("Grenoble,Saint-Martin-d'Hères,")
                && asked["cities"].contains("Voiron")
        );
        assert!(asked["countries_exclude"].contains("EE"));
    }

    #[tokio::test]
    async fn a_domain_is_searched_whatever_the_titles_say() {
        let (freehire, requests) = service(vec![
            page(&[
                ad("a", "Administrateur systèmes"),
                ad("b", "Technicien support"),
            ]),
            page(&[
                ad("a", "Administrateur systèmes"),
                ad("c", "Vendeur informatique"),
            ]),
        ]);
        let search = JobCriteria {
            query: "IT".to_owned(),
            ..criteria(None)
        };
        let mut offers = freehire.search(&search).await.unwrap().offers;
        offers.sort_by(|a, b| a.external_id.cmp(&b.external_id));
        assert_eq!(slugs(&offers), ["a", "b", "c"]);
        assert!(offers.iter().all(|offer| offer.exact));

        let mut asked = [requests.recv().unwrap(), requests.recv().unwrap()].map(|r| asked(&r));
        asked.sort_by_key(|parameters| parameters.contains_key("q"));
        let [by_category, by_title] = &asked;
        assert!(by_category["category"].contains("system_administration,it_support"));
        assert_eq!(by_title["q"], "title:\"informatique\" OR title:\"it\"");
        assert!(!by_title.contains_key("category") && !by_title.contains_key("employment_type"));
    }

    #[tokio::test]
    async fn an_apprenticeship_in_a_domain_is_read_from_the_advert() {
        let (freehire, requests) = service(vec![
            page(&[ad("a", "Alternance - Community manager")]),
            page(&[
                ad("b", "Alternant marketing"),
                ad("c", "Stagiaire marketing"),
                ad("d", "Responsable marketing"),
            ]),
        ]);
        // Le contrat est dans les mots, ou choisi à part : la même recherche.
        let search = JobCriteria {
            query: "Alternance marketing".to_owned(),
            ..criteria(None)
        };
        let mut offers = freehire.search(&search).await.unwrap().offers;
        offers.sort_by(|a, b| a.external_id.cmp(&b.external_id));
        assert_eq!(slugs(&offers), ["a", "b"]);

        let asked = [requests.recv().unwrap(), requests.recv().unwrap()].map(|r| asked(&r));
        let by_category = asked.iter().find(|p| p.contains_key("category")).unwrap();
        assert!(by_category["q"].starts_with("title:\"alternance\" OR title:\"alternant\""));
        let by_title = asked.iter().find(|p| !p.contains_key("category")).unwrap();
        assert_eq!(by_title["employment_type"], "internship");
    }

    #[tokio::test]
    async fn one_answer_out_of_two_is_enough_for_a_domain() {
        let failure = || ("500 Internal Server Error", String::new());
        let search = JobCriteria {
            query: "IT".to_owned(),
            ..criteria(None)
        };
        let answers = vec![page(&[ad("a", "Développeur")]), failure()];
        let (freehire, _requests) = service(answers);
        let found = freehire.search(&search).await.unwrap();
        assert_eq!(found.offers.len(), 1);
        assert!(found.partial, "the offers already known must stay");

        let (freehire, _requests) = service(vec![failure(), failure()]);
        assert!(freehire.search(&search).await.is_err());
        // Un domaine sans catégorie ne pose qu'une question.
        let (freehire, _requests) = service(vec![failure()]);
        let search = JobCriteria {
            query: "Compta".to_owned(),
            ..criteria(None)
        };
        assert!(freehire.search(&search).await.is_err());
    }
}
