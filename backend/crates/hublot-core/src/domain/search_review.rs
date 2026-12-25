//! Bilan de la recherche (`GET /api/stats/search`) : combien de candidatures
//! obtiennent un entretien, et lesquelles.
//!
//! Une recherche d'emploi, c'est peu de données, donc de la prudence : pas de
//! taux sous trois candidatures, et un groupe n'est mis en avant que si l'écart
//! ne tient pas à une seule réponse.

use std::cmp::Reverse;

use serde::Serialize;

use crate::domain::enums::{ApplicationSource, ApplicationStatus, ContractType};

/// Sous ce nombre de candidatures envoyées, un taux ne veut rien dire.
const RATE_MIN_SENT: usize = 3;
/// Ce qu'il faut au moins à un groupe pour être mis en avant, et de combien son
/// taux doit dépasser celui de l'ensemble (25 points).
const BEST_MIN_SENT: usize = 4;
const BEST_MIN_INTERVIEWS: usize = 3;
const BEST_MARGIN: f64 = 0.25;
/// Clé des candidatures dont l'information manque.
const NONE: &str = "none";

/// Ce qu'une candidature envoyée apprend au bilan.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SentApplication {
    pub status: ApplicationStatus,
    pub source: Option<ApplicationSource>,
    pub contract_type: Option<ContractType>,
    pub score: Option<i32>,
    /// Vrai si un entretien réel est déclaré pour elle.
    pub real_interview: bool,
}

impl SentApplication {
    /// Une candidature sans suite compte aussi, si un entretien est déclaré.
    fn got_interview(&self) -> bool {
        self.real_interview
            || matches!(
                self.status,
                ApplicationStatus::Interview
                    | ApplicationStatus::Offer
                    | ApplicationStatus::Accepted
            )
    }

    /// Niveau de compatibilité, comme le lit la personne dans ses filtres.
    fn score_level(&self) -> &'static str {
        match self.score {
            Some(70..) => "high",
            Some(40..) => "medium",
            Some(_) => "low",
            None => NONE,
        }
    }
}

/// Bilan de la recherche (`SearchReview` du contrat).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchReview {
    pub sent: usize,
    /// Envoyées, sans réponse pour l'instant.
    pub waiting: usize,
    pub interviews: usize,
    pub offers: usize,
    pub rejected: usize,
    pub interview_rate: Option<usize>,
    pub by_source: Vec<Group>,
    pub by_contract_type: Vec<Group>,
    pub by_score: Vec<Group>,
    pub best: Option<BestGroup>,
}

/// Candidatures envoyées qui ont un point commun.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Group {
    pub key: &'static str,
    pub sent: usize,
    pub interviews: usize,
    /// Pourcentage entier, `None` sous trois candidatures.
    pub rate: Option<usize>,
}

/// Le groupe qui obtient nettement plus d'entretiens que l'ensemble.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BestGroup {
    pub dimension: Dimension,
    pub key: &'static str,
}

/// Ce qui rapproche les candidatures d'un groupe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Dimension {
    Source,
    ContractType,
    Score,
}

impl SearchReview {
    pub fn new(applications: &[SentApplication]) -> Self {
        let count = |wanted: fn(&SentApplication) -> bool| {
            applications.iter().filter(|a| wanted(a)).count()
        };
        let sent = applications.len();
        let interviews = count(SentApplication::got_interview);

        let mut by_source = group_by(applications, |a| {
            a.source.map_or(NONE, ApplicationSource::as_str)
        });
        let mut by_contract_type = group_by(applications, |a| {
            a.contract_type.map_or(NONE, ContractType::as_str)
        });
        let mut by_score = group_by(applications, SentApplication::score_level);
        // Ce qui marche le mieux d'abord ; ce qui manque de données à la fin.
        for groups in [&mut by_source, &mut by_contract_type] {
            groups.sort_by_key(|g| (g.key == NONE, Reverse(g.rate), Reverse(g.sent), g.key));
        }
        // La compatibilité garde son ordre naturel.
        by_score.sort_by_key(|g| ["high", "medium", "low"].iter().position(|k| *k == g.key));
        by_score.sort_by_key(|g| g.key == NONE);

        let best = [
            (Dimension::Source, &by_source),
            (Dimension::ContractType, &by_contract_type),
            (Dimension::Score, &by_score),
        ]
        .into_iter()
        .flat_map(|(dimension, groups)| groups.iter().map(move |group| (dimension, group)))
        .filter(|(_, group)| group.key != NONE && group.stands_out(sent, interviews))
        .min_by_key(|(_, group)| (Reverse(group.rate), Reverse(group.sent)))
        .map(|(dimension, group)| BestGroup {
            dimension,
            key: group.key,
        });

        Self {
            sent,
            waiting: count(|a| a.status == ApplicationStatus::Applied && !a.got_interview()),
            interviews,
            offers: count(|a| {
                matches!(
                    a.status,
                    ApplicationStatus::Offer | ApplicationStatus::Accepted
                )
            }),
            rejected: count(|a| a.status == ApplicationStatus::Rejected),
            interview_rate: rate(interviews, sent),
            by_source,
            by_contract_type,
            by_score,
            best,
        }
    }
}

impl Group {
    /// Vrai si, même avec un entretien de moins, le taux du groupe dépasserait
    /// nettement celui de l'ensemble : une réponse chanceuse ne suffit pas.
    fn stands_out(&self, sent: usize, interviews: usize) -> bool {
        let share = |interviews: usize, sent: usize| interviews as f64 / sent as f64;
        self.sent >= BEST_MIN_SENT
            && self.interviews >= BEST_MIN_INTERVIEWS
            && share(self.interviews - 1, self.sent) - share(interviews, sent) >= BEST_MARGIN
    }
}

/// Pourcentage arrondi, `None` quand il y a trop peu de candidatures.
fn rate(interviews: usize, sent: usize) -> Option<usize> {
    (sent >= RATE_MIN_SENT).then(|| (200 * interviews + sent) / (2 * sent))
}

fn group_by(
    applications: &[SentApplication],
    key: fn(&SentApplication) -> &'static str,
) -> Vec<Group> {
    let mut groups: Vec<Group> = Vec::new();
    for application in applications {
        let key = key(application);
        let index = groups.iter().position(|group| group.key == key);
        let index = index.unwrap_or_else(|| {
            groups.push(Group {
                key,
                sent: 0,
                interviews: 0,
                rate: None,
            });
            groups.len() - 1
        });
        groups[index].sent += 1;
        groups[index].interviews += usize::from(application.got_interview());
    }
    for group in &mut groups {
        group.rate = rate(group.interviews, group.sent);
    }
    groups
}

#[cfg(test)]
mod tests {
    use super::*;
    use ApplicationSource::{Indeed, Linkedin, Referral};

    fn application(
        source: Option<ApplicationSource>,
        status: ApplicationStatus,
    ) -> SentApplication {
        SentApplication {
            status,
            source,
            contract_type: None,
            score: None,
            real_interview: false,
        }
    }

    /// `interviews` candidatures en entretien parmi `sent`, venues de `source`.
    fn from(source: ApplicationSource, sent: usize, interviews: usize) -> Vec<SentApplication> {
        (0..sent)
            .map(|i| {
                let status = if i < interviews {
                    ApplicationStatus::Interview
                } else {
                    ApplicationStatus::Applied
                };
                application(Some(source), status)
            })
            .collect()
    }

    fn group(key: &'static str, sent: usize, interviews: usize, rate: Option<usize>) -> Group {
        Group {
            key,
            sent,
            interviews,
            rate,
        }
    }

    fn best(applications: &[SentApplication]) -> Option<&'static str> {
        SearchReview::new(applications).best.map(|best| best.key)
    }

    #[test]
    fn nothing_sent_is_an_empty_review() {
        let review = SearchReview::new(&[]);
        assert_eq!((review.sent, review.interview_rate), (0, None));
        assert!(review.by_source.is_empty() && review.by_score.is_empty());
        assert_eq!(review.best, None);
    }

    #[test]
    fn an_interview_counts_whatever_happened_next() {
        use ApplicationStatus::{Accepted, Applied, Interview, Offer, Rejected};
        let mut applications: Vec<SentApplication> = [
            Applied, Applied, Interview, Offer, Accepted, Rejected, Rejected,
        ]
        .map(|status| application(None, status))
        .to_vec();
        // Déclarés, même si le statut n'a pas suivi ou si la réponse est « non ».
        applications[1].real_interview = true;
        applications[6].real_interview = true;

        let review = SearchReview::new(&applications);
        assert_eq!(review.sent, 7);
        assert_eq!(review.waiting, 1);
        assert_eq!(review.interviews, 5);
        assert_eq!(review.offers, 2);
        assert_eq!(review.rejected, 2);
        assert_eq!(review.interview_rate, Some(71));
    }

    #[test]
    fn groups_have_no_rate_under_three_applications() {
        let mut applications = from(Linkedin, 2, 2);
        applications.extend(from(Indeed, 3, 1));
        applications.extend(from(Referral, 4, 0));
        applications.push(application(None, ApplicationStatus::Applied));
        assert_eq!(
            SearchReview::new(&applications).by_source,
            [
                group("indeed", 3, 1, Some(33)),
                group("referral", 4, 0, Some(0)),
                group("linkedin", 2, 2, None),
                group("none", 1, 0, None),
            ]
        );
    }

    #[test]
    fn compatibility_keeps_its_natural_order() {
        let mut applications = from(Linkedin, 5, 0);
        for (application, score) in applications.iter_mut().zip([0, 39, 40, 69, 70]) {
            application.score = Some(score);
        }
        applications.extend(from(Linkedin, 1, 0));
        let groups = SearchReview::new(&applications).by_score;
        let read: Vec<(&str, usize)> = groups.iter().map(|g| (g.key, g.sent)).collect();
        assert_eq!(read, [("high", 1), ("medium", 2), ("low", 2), ("none", 1)]);
    }

    #[test]
    fn the_example_of_the_contract_singles_out_referrals() {
        let mut applications = from(Referral, 4, 3);
        applications.extend(from(Linkedin, 20, 2));
        // Huit annonces très compatibles, quatre entretiens : bien, sans plus.
        for index in [0, 1, 4, 5, 10, 11, 12, 13] {
            applications[index].score = Some(80);
        }
        let review = SearchReview::new(&applications);
        assert_eq!(review.interview_rate, Some(21));
        assert_eq!(review.by_source[0], group("referral", 4, 3, Some(75)));
        assert_eq!(review.by_score[0], group("high", 8, 4, Some(50)));
        assert_eq!(
            review.best,
            Some(BestGroup {
                dimension: Dimension::Source,
                key: "referral"
            })
        );
    }

    #[test]
    fn one_lucky_answer_is_not_a_conclusion() {
        let with = |sent, interviews, others| {
            let mut applications = from(Referral, sent, interviews);
            applications.extend(from(Linkedin, others, 0));
            best(&applications)
        };
        // Trois sur trois impressionne, mais ce ne sont que trois candidatures.
        assert_eq!(with(3, 3, 40), None);
        assert_eq!(with(20, 2, 80), None);
        // Le double de l'ensemble (30 % contre 14 %), mais encore trop près.
        let mut close = from(Referral, 10, 3);
        close.extend(from(Linkedin, 40, 4));
        assert_eq!(best(&close), None);
        // Quatre envois et trois entretiens : seulement face à assez d'autres.
        assert_eq!(with(4, 3, 7), None);
        assert_eq!(with(4, 3, 8), Some("referral"));
    }

    #[test]
    fn missing_information_is_never_the_best_group() {
        let mut applications = from(Linkedin, 20, 0);
        applications.extend((0..5).map(|_| application(None, ApplicationStatus::Interview)));
        assert_eq!(best(&applications), None);
    }

    /// Des milliers de recherches où aucune source n'est meilleure : la règle ne
    /// doit presque jamais en désigner une.
    #[test]
    fn chance_alone_rarely_singles_out_a_group() {
        // Nombres au hasard, les mêmes à chaque lancement.
        let mut seed: u64 = 7;
        let mut random = |below: u64| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 33) % below
        };
        for (sent, one_in) in [(12, 5), (25, 5), (50, 10), (50, 3), (100, 5)] {
            let wrong = (0..1000)
                .filter(|_| {
                    let applications: Vec<SentApplication> = (0..sent)
                        .map(|_| {
                            let source = ApplicationSource::ALL[random(6) as usize];
                            let contract = ContractType::ALL[random(3) as usize];
                            let invited = random(one_in) == 0;
                            SentApplication {
                                contract_type: Some(contract),
                                score: Some(random(100) as i32),
                                real_interview: invited,
                                ..application(Some(source), ApplicationStatus::Applied)
                            }
                        })
                        .collect();
                    best(&applications).is_some()
                })
                .count();
            assert!(
                wrong <= 100,
                "{wrong} of 1000 for {sent} sent, 1 in {one_in}"
            );
        }
    }
}
