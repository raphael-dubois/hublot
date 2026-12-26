//! freehire (<https://freehire.me/docs/api.md>) : il rassemble les offres des
//! sites d'emploi et des sites d'employeurs, sans clé.
//!
//! Ses conditions réservent l'usage gratuit à sa propre recherche. Montrer ses
//! offres à d'autres personnes, payant ou non, demande un forfait : voir
//! `JOB_SEARCH_ACCESS`.

use std::time::Duration;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use reqwest::{Client, Url, redirect};
use serde::Deserialize;

use crate::domain::enums::RemotePolicy;
use crate::domain::job_search::{JobCriteria, OFFER_TEXT_MAX};
use crate::domain::validate::{SHORT_TEXT_MAX, URL_MAX};
use crate::job_search::place::Place;
use crate::job_search::reading::{self, Salary};
use crate::job_search::words::Words;
use crate::job_search::{Found, FoundOffer, OfferSource, SourceError, arrange, contract, sites};

const ADDRESS: &str = "https://freehire.me/api/v1/agent/jobs/search";
/// Offres demandées d'un coup : le maximum du service.
const PAGE: usize = 100;
/// Cent annonces pèsent rarement plus de 1 Mo.
const MAX_BYTES: usize = 8 * 1024 * 1024;
/// En dessous, des offres proches aident la personne.
const ENOUGH: usize = 25;
/// Offres proches gardées : les premières que le service juge utiles.
const MAX_CLOSE: usize = 40;
/// Sites suisses : le service prend le canton de Fribourg, « FR », pour la France.
const SWISS_SITES: &[&str] = &["jobroom", "jobsch"];

/// Le service, et l'adresse où le joindre.
pub struct Freehire {
    client: Client,
    address: Url,
}

impl Freehire {
    pub fn new() -> Self {
        // Ignoré si le fournisseur de chiffrement est déjà installé.
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = Client::builder()
            .https_only(true)
            .redirect(redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("hublot/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("the HTTP client configuration is static and valid");
        Self {
            client,
            address: Url::parse(ADDRESS).expect("the address is static and valid"),
        }
    }

    /// Une page d'offres, et leur nombre total chez le service. La taille est bornée
    /// pendant la réception.
    async fn ask(&self, parameters: &[(&str, String)]) -> Result<(Vec<Ad>, usize), SourceError> {
        let request = self.client.get(self.address.clone()).query(parameters);
        let mut response = request
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(failed)?;
        let mut body = Vec::new();
        while let Some(piece) = response.chunk().await.map_err(failed)? {
            if body.len() + piece.len() > MAX_BYTES {
                return Err(SourceError("the answer is too large".to_owned()));
            }
            body.extend_from_slice(&piece);
        }
        let page: Page = serde_json::from_slice(&body)
            .map_err(|err| SourceError(format!("unreadable answer: {err}")))?;
        // Une annonce illisible n'empêche pas de lire les autres.
        let ads = page
            .data
            .into_iter()
            .filter_map(|ad| serde_json::from_value(ad).ok())
            .collect();
        Ok((ads, page.meta.total))
    }
}

impl Default for Freehire {
    fn default() -> Self {
        Self::new()
    }
}

/// Raison d'un échec, sans l'adresse : elle contient ce que la personne cherche.
fn failed(err: reqwest::Error) -> SourceError {
    SourceError(match err.status() {
        Some(status) => format!("the service answered {status}"),
        None => err.without_url().to_string(),
    })
}

#[async_trait]
impl OfferSource for Freehire {
    /// Demande d'abord les offres dont l'intitulé contient tous les mots. S'il y
    /// en a peu, une seconde demande ajoute les offres proches.
    async fn search(&self, criteria: &JobCriteria) -> Result<Found, SourceError> {
        let Some(chosen_sites) = sites::parameters(&criteria.sites) else {
            return Ok(Found::default());
        };
        let words = Words::new(&criteria.query, criteria.contract_type);
        let place = Place::new(criteria.place.as_deref());
        let common = [
            (
                "posted_within_days",
                criteria.posted_within_days.to_string(),
            ),
            ("limit", PAGE.to_string()),
            ("description_format", "text".to_owned()),
        ];
        let parameters = |request: String| {
            let mut parameters = vec![("q", request)];
            parameters.extend(common.iter().cloned());
            parameters.extend(place.parameters());
            parameters.extend(chosen_sites.iter().cloned());
            parameters
        };
        let read = |ads: Vec<Ad>| -> Vec<FoundOffer> {
            ads.into_iter()
                .filter_map(|ad| ad.read(criteria, &place, &words))
                .collect()
        };

        let mut exact = parameters(words.exact());
        exact.push(("sort", "posted_at".to_owned()));
        let (ads, total) = self.ask(&exact).await?;
        let mut offers = read(ads);
        if offers.iter().filter(|offer| offer.exact).count() < ENOUGH
            && let Some(wider) = words.wider()
        {
            match self.ask(&parameters(wider)).await {
                Ok((ads, _)) => offers.extend(read(ads).into_iter().take(MAX_CLOSE)),
                // Les offres exactes suffisent à répondre.
                Err(err) => tracing::warn!(error = %err, "the wider job search failed"),
            }
        }
        Ok(Found {
            offers: arrange(offers),
            truncated: total > PAGE,
        })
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
    posted_at: Option<DateTime<Utc>>,
    closed_at: Option<DateTime<Utc>>,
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
    /// recherche : fermée, hors de France, autre métier ou autre contrat.
    fn read(self, criteria: &JobCriteria, place: &Place, words: &Words) -> Option<FoundOffer> {
        let title = reading::title(&self.title, SHORT_TEXT_MAX);
        let company = reading::company(&self.company, SHORT_TEXT_MAX);
        let text = reading::body(
            self.description.as_deref().unwrap_or_default(),
            OFFER_TEXT_MAX,
        );
        let countries = self.countries.unwrap_or_default();
        let unusable = [&self.public_slug, &title, &company]
            .iter()
            .any(|value| value.is_empty());
        if unusable
            || self.closed_at.is_some()
            || !Place::accepts(&countries)
            || SWISS_SITES.contains(&self.source.as_str())
            || !words.close_to(&title)
        {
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
        let enrichment = self.enrichment.unwrap_or_default();
        let salary = Salary {
            min: enrichment.salary_min,
            max: enrichment.salary_max,
            currency: enrichment.salary_currency.as_deref().unwrap_or_default(),
            period: enrichment.salary_period.as_deref().unwrap_or_default(),
        };
        Some(FoundOffer {
            exact: words.all_in(&title),
            contract_type,
            remote_policy: match self.work_mode.as_deref() {
                Some("remote") => Some(RemotePolicy::Remote),
                Some("hybrid") => Some(RemotePolicy::Hybrid),
                Some("onsite") => Some(RemotePolicy::Onsite),
                _ => None,
            },
            salary: salary.label(),
            location: place
                .label(
                    self.location.as_deref().unwrap_or_default(),
                    &self.cities.unwrap_or_default(),
                    &countries,
                )
                .map(|label| reading::shorten(&label, SHORT_TEXT_MAX)),
            url: address(&[self.apply_url, self.url], &self.public_slug)?,
            posted_on: self.posted_at.map(|at| at.date_naive()),
            external_id: self.public_slug,
            distance_km: None,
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
/// chez freehire. Elle finit dans un lien : rien d'autre que `https` n'est accepté.
fn address(known: &[Option<String>], slug: &str) -> Option<String> {
    let safe = |text: &str| {
        Url::parse(text)
            .ok()
            .filter(|url| url.scheme() == "https" && url.has_host())
            .map(String::from)
            .filter(|url| url.len() <= URL_MAX)
    };
    known
        .iter()
        .flatten()
        .find_map(|url| safe(url))
        .or_else(|| safe(&format!("https://freehire.me/jobs/{slug}")))
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc::{Receiver, channel};

    use serde_json::{Value, json};

    use super::*;
    use crate::domain::enums::{ApplicationSource, ContractType, JobSite};

    /// Faux service sur cette machine : il donne ces réponses l'une après l'autre,
    /// et retient les adresses demandées.
    fn service(answers: Vec<(&'static str, String)>) -> (Freehire, Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/search", listener.local_addr().unwrap());
        let (asked, requests) = channel();
        std::thread::spawn(move || {
            for (status, body) in answers {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = [0; 4096];
                let read = stream.read(&mut request).unwrap();
                let request = String::from_utf8_lossy(&request[..read]).into_owned();
                asked
                    .send(request.lines().next().unwrap().to_owned())
                    .unwrap();
                write!(
                    stream,
                    "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        let _ = rustls::crypto::ring::default_provider().install_default();
        let freehire = Freehire {
            client: Client::builder().no_proxy().build().unwrap(),
            address: Url::parse(&address).unwrap(),
        };
        (freehire, requests)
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
                posted_on: chrono::NaiveDate::from_ymd_opt(2026, 12, 20),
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
        let offers = freehire.search(&criteria(None)).await.unwrap().offers;
        assert_eq!(slugs(&offers), ["exacte"]);
    }

    #[test]
    fn the_real_service_is_only_reached_over_https() {
        assert_eq!(Freehire::new().address.scheme(), "https");
    }
}
