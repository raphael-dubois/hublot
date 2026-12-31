//! Régler les recherches d'offres : ce qu'un agent essaie, puis propose.
//!
//! - Aucune fonction d'ici n'écrit dans une recherche. `create_search` et `update_search`
//!   gardent une proposition, et la personne répond dans Hublot, avec sa session : une
//!   annonce piégée ne peut donc rien changer, même si elle trompe l'agent.
//! - Un essai n'enregistre rien : ni la recherche, ni les offres, ni leur lecture.
//! - Les filtres et leurs limites sont ceux du formulaire. Seul le lieu est lu plus
//!   strictement : l'agent ne voit pas la liste où la personne choisit sa commune.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::agents::tools::{Answer, SearchLine, ToolError, Visitor, checked_word, refuse};
use crate::domain::agent::one_line;
use crate::domain::enums::{ContractType, JobSite, ProposalState, RemotePolicy};
use crate::domain::job_search::{
    JobCriteria, JobCriteriaInput, JobOffer, JobSearch, MAX_SEARCHES, StoredSearch, is_too_short,
};
use crate::domain::serde_ext::{double_option, utc_seconds, utc_seconds_opt};
use crate::error::CoreError;
use crate::job_search::place::{Clear, Unclear, read_clearly};
use crate::job_search::{self, towns};
use crate::messages::agent as msg;
use crate::messages::field;
use crate::repo;
use crate::repo::search_proposals::{NewProposal, Outcome};

/// Offres montrées par un essai : assez pour juger un filtre.
const PREVIEWED: usize = 20;
/// Longueur d'un lieu répété dans un refus.
const PLACE_SHOWN: usize = 80;

/// Filtres d'un essai.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filters {
    query: String,
    place: Option<String>,
    radius_km: Option<i32>,
    contract_type: Option<ContractType>,
    posted_within_days: Option<i32>,
}

/// Nouvelle recherche. `flatten` ne va pas avec `deny_unknown_fields` : les filtres y sont
/// répétés.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Creation {
    query: String,
    place: Option<String>,
    radius_km: Option<i32>,
    contract_type: Option<ContractType>,
    posted_within_days: Option<i32>,
    reason: String,
}

/// Ce qui change dans une recherche : un champ absent ne bouge pas, `null` le vide.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    search_id: Uuid,
    #[serde(default, deserialize_with = "double_option")]
    query: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    place: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    radius_km: Option<Option<i32>>,
    #[serde(default, deserialize_with = "double_option")]
    contract_type: Option<Option<ContractType>>,
    #[serde(default, deserialize_with = "double_option")]
    posted_within_days: Option<Option<i32>>,
    reason: String,
}

/// Filtres d'une recherche, tels qu'un agent les lit et les envoie.
#[derive(Serialize)]
struct FilterLine {
    query: String,
    place: Option<String>,
    radius_km: Option<i32>,
    contract_type: Option<ContractType>,
    posted_within_days: i32,
    /// Seuls sites cherchés, si la personne en a choisi. Un agent ne les change pas.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sites: Vec<JobSite>,
}

impl From<JobCriteria> for FilterLine {
    fn from(criteria: JobCriteria) -> Self {
        Self {
            query: criteria.query,
            place: criteria.place,
            radius_km: criteria.radius_km,
            contract_type: criteria.contract_type,
            posted_within_days: criteria.posted_within_days,
            sites: criteria.sites,
        }
    }
}

/// Offre trouvée par un essai. Elle n'est pas gardée : elle n'a pas d'`id`.
#[derive(Serialize)]
struct PreviewLine {
    title: String,
    company: String,
    location: Option<String>,
    distance_km: Option<i32>,
    contract_type: Option<ContractType>,
    remote_policy: Option<RemotePolicy>,
    salary: Option<String>,
    site: String,
    url: String,
    posted_on: Option<Date>,
    /// Vrai si l'intitulé contient tous les mots cherchés.
    exact: bool,
    /// Vrai si une recherche de la personne l'a déjà trouvée.
    already_found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    matching_skills: Option<Vec<String>>,
}

/// Proposition, telle que l'agent qui l'a faite la relit.
#[derive(Serialize)]
struct ProposalLine {
    id: Uuid,
    search_id: Option<Uuid>,
    before: Option<FilterLine>,
    after: FilterLine,
    state: ProposalState,
    #[serde(serialize_with = "utc_seconds")]
    proposed_at: OffsetDateTime,
    #[serde(serialize_with = "utc_seconds_opt")]
    answered_at: Option<OffsetDateTime>,
}

impl Visitor<'_> {
    pub(super) async fn preview_search(&self, filters: Filters) -> Result<Answer, ToolError> {
        self.ensure_job_search()?;
        let criteria = checked(Wanted {
            query: filters.query,
            place: read_place(filters.place, filters.radius_km)?,
            contract_type: filters.contract_type,
            posted_within_days: filters.posted_within_days,
            sites: Vec::new(),
        })?;
        if let Err(minutes) = self.tries.take(self.user_id(), self.now) {
            return refuse(&msg::too_many_tries(minutes));
        }
        let found = job_search::preview(self.pool, self.offers, self.user_id(), &criteria)
            .await
            .map_err(|err| match err {
                CoreError::JobSearchUnavailable(reason) => {
                    tracing::warn!(error = reason, "agent preview failed");
                    ToolError::Refused(msg::SERVICE_DOWN.to_owned())
                }
                err => err.into(),
            })?;
        let total = found.offers.len();
        let exact = found.offers.iter().filter(|(offer, _)| offer.exact).count();
        let lines: Vec<PreviewLine> = found
            .offers
            .into_iter()
            .take(PREVIEWED)
            .map(|(offer, known)| self.preview_line(offer, known))
            .collect();
        let mut answer = json!({
            "filters": FilterLine::from(criteria),
            "offers": lines,
            "total": total,
            "exact": exact,
            "more_exist": found.truncated,
            "dismissed": found.dismissed,
            "warning": msg::THIRD_PARTY_TEXT
        });
        if found.partial {
            answer["note"] = json!(msg::PREVIEW_PARTIAL);
        }
        Answer::new(answer)
    }

    fn preview_line(&self, offer: JobOffer, already_found: bool) -> PreviewLine {
        PreviewLine {
            title: offer.title,
            company: offer.company,
            location: offer.location,
            distance_km: offer.distance_km,
            contract_type: offer.contract_type,
            remote_policy: offer.remote_policy,
            salary: offer.salary,
            site: offer.site,
            url: offer.url,
            posted_on: offer.posted_on,
            exact: offer.exact,
            already_found,
            matching_skills: self.agent.can_read_profile.then_some(offer.skills),
        }
    }

    pub(super) async fn create_search(&self, new: Creation) -> Result<Answer, ToolError> {
        self.ensure_job_search()?;
        let reason = checked_word(&new.reason)?;
        let criteria = checked(Wanted {
            query: new.query,
            place: read_place(new.place, new.radius_km)?,
            contract_type: new.contract_type,
            posted_within_days: new.posted_within_days,
            sites: Vec::new(),
        })?;
        let known = repo::job_search::list(self.pool, self.user_id()).await?;
        let count = known.len();
        if let Some(same) = twin(known, &criteria, None) {
            return Answer::new(json!({
                "already_exists": true,
                "search": SearchLine::from(JobSearch::new(same)),
                "note": msg::SEARCH_EXISTS
            }));
        }
        if count >= MAX_SEARCHES {
            return refuse(msg::SEARCHES_FULL);
        }
        self.propose(None, criteria, &reason).await
    }

    pub(super) async fn update_search(&self, change: Change) -> Result<Answer, ToolError> {
        self.ensure_job_search()?;
        let reason = checked_word(&change.reason)?;
        let known = repo::job_search::list(self.pool, self.user_id()).await?;
        // Une recherche d'un autre compte n'est pas dans cette liste : elle n'existe pas.
        let Some(search) = known.iter().find(|search| search.id == change.search_id) else {
            return refuse(msg::SEARCH_GONE);
        };
        let search = search.clone();
        let criteria = change.over(&search.criteria)?;
        if criteria == search.criteria {
            return refuse(msg::SAME_SEARCH);
        }
        if let Some(same) = twin(known, &criteria, Some(search.id)) {
            return Answer::new(json!({
                "already_exists": true,
                "search": SearchLine::from(JobSearch::new(same)),
                "note": msg::TWIN_SEARCH
            }));
        }
        self.propose(Some(search), criteria, &reason).await
    }

    /// Garde la proposition, et dit à l'agent où la personne y répondra.
    async fn propose(
        &self,
        search: Option<StoredSearch>,
        after: JobCriteria,
        reason: &str,
    ) -> Result<Answer, ToolError> {
        let new = NewProposal {
            search: search.as_ref(),
            after: &after,
            reason,
        };
        let id =
            match repo::search_proposals::propose(self.pool, self.agent, &new, self.now).await? {
                Outcome::Waiting(id) => id,
                Outcome::NotAllowed => return refuse(msg::RIGHT_NOT_GIVEN),
                Outcome::Outdated => return refuse(msg::SEARCH_MOVED),
                Outcome::TooMany => return refuse(msg::TOO_MANY_PROPOSALS),
            };
        Answer::new(json!({
            "proposal_id": id,
            "state": ProposalState::Waiting,
            "search_id": search.as_ref().map(|search| search.id),
            "before": search.map(|search| FilterLine::from(search.criteria)),
            "after": FilterLine::from(after),
            "accept_at": format!("{}/app/offers", self.site),
            "note": msg::PROPOSAL_SENT
        }))
    }

    /// Ce que cet agent a proposé, et la réponse de la personne.
    pub(super) async fn own_proposals(
        &self,
        searches: &[StoredSearch],
    ) -> Result<Value, ToolError> {
        let proposals = repo::search_proposals::list(self.pool, self.user_id()).await?;
        let lines: Vec<ProposalLine> = proposals
            .into_iter()
            .filter(|proposal| proposal.agent_id == self.agent.id)
            .map(|proposal| proposal.with_searches(searches))
            .map(|proposal| ProposalLine {
                id: proposal.id,
                search_id: proposal.search_id,
                before: proposal.before.map(|before| before.0.into()),
                after: proposal.after.0.into(),
                state: proposal.state,
                proposed_at: proposal.proposed_at,
                answered_at: proposal.answered_at,
            })
            .collect();
        Ok(json!(lines))
    }
}

/// Recherche qui pose déjà cette question, sauf `except`.
fn twin(
    known: Vec<StoredSearch>,
    criteria: &JobCriteria,
    except: Option<Uuid>,
) -> Option<StoredSearch> {
    known
        .into_iter()
        .find(|search| Some(search.id) != except && search.criteria.asks_the_same(criteria))
}

/// Un lieu compris : son nom, sa commune et sa distance.
#[derive(Default)]
struct Spot {
    place: Option<String>,
    town_code: Option<String>,
    radius_km: Option<i32>,
}

/// Filtres dont le lieu est déjà compris.
struct Wanted {
    query: String,
    place: Spot,
    contract_type: Option<ContractType>,
    posted_within_days: Option<i32>,
    sites: Vec<JobSite>,
}

/// Les vérifications du formulaire, avec des refus qu'un agent peut corriger.
fn checked(wanted: Wanted) -> Result<JobCriteria, ToolError> {
    let query = one_line(&wanted.query);
    if is_too_short(&query) {
        return refuse(&format!("`query` : {}", field::QUERY_TOO_SHORT));
    }
    let input = JobCriteriaInput {
        query: Some(query),
        place: wanted.place.place,
        town_code: wanted.place.town_code,
        radius_km: wanted.place.radius_km,
        contract_type: wanted.contract_type,
        posted_within_days: wanted.posted_within_days,
        sites: wanted.sites,
    };
    input.validate().map_err(|err| match err.details() {
        Some(details) => {
            let wrong: Vec<String> = details
                .iter()
                .map(|(name, message)| format!("`{name}` : {message}"))
                .collect();
            ToolError::Refused(wrong.join(" "))
        }
        None => err.into(),
    })
}

/// Lit un lieu et son rayon, sans rien deviner.
fn read_place(place: Option<String>, radius_km: Option<i32>) -> Result<Spot, ToolError> {
    let text = one_line(place.as_deref().unwrap_or_default());
    if text.is_empty() {
        return match radius_km {
            Some(_) => refuse(msg::RADIUS_WITHOUT_PLACE),
            None => Ok(Spot::default()),
        };
    }
    let shown = |name: String| name.chars().take(PLACE_SHOWN).collect::<String>();
    match read_clearly(&text) {
        Ok(Clear::Town(code)) => Ok(Spot {
            place: towns::find(code).map(|town| town.name.to_owned()),
            town_code: Some(code.to_owned()),
            radius_km,
        }),
        Ok(Clear::Wide) if radius_km.is_some() => refuse(msg::RADIUS_WITHOUT_TOWN),
        Ok(Clear::Wide) => Ok(Spot {
            place: Some(text),
            ..Spot::default()
        }),
        Err(Unclear::Unknown(name)) => refuse(&msg::unknown_place(&shown(name))),
        Err(Unclear::Several(name, towns)) => refuse(&msg::several_places(&shown(name), &towns)),
        Err(Unclear::Department(name)) => refuse(&msg::whole_department(&shown(name))),
        Err(Unclear::TownOrRemote) => refuse(msg::TOWN_OR_REMOTE),
    }
}

impl Change {
    /// La recherche, une fois changée. Le formulaire envoie le lieu d'un bloc ; ici, chaque
    /// champ compte seul : changer le rayon garde la commune, changer de commune garde le
    /// rayon.
    fn over(self, current: &JobCriteria) -> Result<JobCriteria, ToolError> {
        let nothing_sent = self.query.is_none()
            && self.place.is_none()
            && self.radius_km.is_none()
            && self.contract_type.is_none()
            && self.posted_within_days.is_none();
        if nothing_sent {
            return refuse(msg::NOTHING_TO_CHANGE);
        }
        let not_emptied = |name: &str| refuse(&format!("`{name}` : {}", msg::FIELD_NOT_EMPTIED));
        let query = match self.query {
            Some(None) => return not_emptied("query"),
            Some(Some(query)) => query,
            None => current.query.clone(),
        };
        let posted_within_days = match self.posted_within_days {
            Some(None) => return not_emptied("posted_within_days"),
            Some(days) => days,
            None => Some(current.posted_within_days),
        };
        // Une recherche enregistrée avant que Hublot connaisse les communes.
        let current = towns::locate(current.clone());
        let place = match (self.place, self.radius_km) {
            (None, None) => Spot {
                place: current.place,
                town_code: current.town_code,
                radius_km: current.radius_km,
            },
            // Seulement le rayon : la commune reste.
            (None, Some(radius_km)) => match (current.town_code, radius_km) {
                (Some(_), None) => return refuse(msg::RADIUS_NOT_EMPTIED),
                (Some(town_code), radius_km) => Spot {
                    place: current.place,
                    town_code: Some(town_code),
                    radius_km,
                },
                (None, Some(_)) if current.place.is_none() => {
                    return refuse(msg::RADIUS_WITHOUT_PLACE);
                }
                (None, Some(_)) => return refuse(msg::RADIUS_WITHOUT_TOWN),
                (None, None) => Spot {
                    place: current.place,
                    ..Spot::default()
                },
            },
            (Some(place), radius_km) => {
                let mut spot = read_place(place, radius_km.flatten())?;
                if spot.town_code.is_some() {
                    match radius_km {
                        Some(None) => return refuse(msg::RADIUS_NOT_EMPTIED),
                        Some(_) => {}
                        None => spot.radius_km = current.radius_km,
                    }
                }
                spot
            }
        };
        checked(Wanted {
            query,
            place,
            contract_type: self.contract_type.unwrap_or(current.contract_type),
            posted_within_days,
            sites: current.sites,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grenoble() -> JobCriteria {
        JobCriteria {
            query: "administrateur réseaux".to_owned(),
            place: Some("Grenoble".to_owned()),
            town_code: Some("38185".to_owned()),
            radius_km: Some(50),
            contract_type: Some(ContractType::Apprenticeship),
            posted_within_days: 7,
            sites: vec![JobSite::Linkedin],
        }
    }

    fn change(mut body: Value) -> Result<JobCriteria, String> {
        body["search_id"] = json!(Uuid::nil());
        body["reason"] = json!("Pour voir.");
        let change: Change = serde_json::from_value(body).unwrap();
        change.over(&grenoble()).map_err(|err| match err {
            ToolError::Refused(message) => message,
            other => panic!("{other:?}"),
        })
    }

    #[test]
    fn only_what_is_sent_changes() {
        let start = grenoble();
        for (body, expected) in [
            (
                json!({ "query": "technicien support" }),
                JobCriteria {
                    query: "technicien support".to_owned(),
                    ..start.clone()
                },
            ),
            (
                json!({ "radius_km": 10 }),
                JobCriteria {
                    radius_km: Some(10),
                    ..start.clone()
                },
            ),
            (
                json!({ "place": "38240 Meylan" }),
                JobCriteria {
                    place: Some("Meylan".to_owned()),
                    town_code: Some("38229".to_owned()),
                    ..start.clone()
                },
            ),
            (
                json!({ "contract_type": null }),
                JobCriteria {
                    contract_type: None,
                    ..start.clone()
                },
            ),
            (
                json!({ "posted_within_days": 30 }),
                JobCriteria {
                    posted_within_days: 30,
                    ..start.clone()
                },
            ),
            // Sans commune, il n'y a plus de rayon.
            (
                json!({ "place": null }),
                JobCriteria {
                    place: None,
                    town_code: None,
                    radius_km: None,
                    ..start.clone()
                },
            ),
            (
                json!({ "place": "Bretagne", "radius_km": null }),
                JobCriteria {
                    place: Some("Bretagne".to_owned()),
                    town_code: None,
                    radius_km: None,
                    ..start.clone()
                },
            ),
        ] {
            assert_eq!(change(body.clone()).unwrap(), expected, "{body}");
        }
    }

    #[test]
    fn a_change_that_makes_no_sense_is_explained() {
        for (body, expected) in [
            (json!({}), "Envoyez au moins un filtre"),
            (json!({ "query": null }), "`query` : ce filtre ne se vide"),
            (json!({ "query": "n" }), "Une seule lettre"),
            (
                json!({ "query": "  " }),
                "`query` : Ce champ est obligatoire",
            ),
            (json!({ "posted_within_days": null }), "ne se vide pas"),
            (json!({ "posted_within_days": 3 }), "Valeur invalide"),
            (json!({ "radius_km": null }), "Mettez 0"),
            (json!({ "radius_km": 15 }), "`radius_km` : Valeur invalide"),
            (
                json!({ "place": null, "radius_km": 10 }),
                "Un rayon sans lieu",
            ),
            (
                json!({ "place": "Bretagne", "radius_km": 10 }),
                "une seule commune",
            ),
            (
                json!({ "place": "Nulle-Part" }),
                "Lieu introuvable : « Nulle-Part »",
            ),
            (json!({ "place": "Valence" }), "26000 Valence"),
            (json!({ "place": "Isère" }), "est un département"),
            (json!({ "place": "Lyon ou télétravail" }), "en même temps"),
        ] {
            let refusal = change(body.clone()).unwrap_err();
            assert!(refusal.contains(expected), "{body}: {refusal}");
        }
    }
}
