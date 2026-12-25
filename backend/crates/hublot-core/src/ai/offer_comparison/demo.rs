//! Mode démo de la comparaison : un avis bâti avec les vraies données des deux
//! candidatures. Sans IA, donc toujours la même réponse.

use std::cmp::Ordering;

use serde_json::{Value, json};

use super::remote_label;
use crate::ai::context::contract_label;
use crate::domain::application::Application;
use crate::domain::{ContractType, Language, RemotePolicy};

/// Les critères, et l'écart à partir duquel une annonce l'emporte.
const CRITERIA: [(&str, i32); 4] = [
    ("Compatibilité", 5),
    ("Rémunération", 1),
    ("Télétravail", 1),
    ("Contrat", 1),
];

/// Réponse simulée, au même format que celle de l'IA. `sought` : les contrats
/// que la personne recherche.
pub fn compare(first: &Application, second: &Application, sought: &[ContractType]) -> Value {
    // Deux postes de la même entreprise se distinguent par leur intitulé.
    let (a, b) = if first.company == second.company {
        (&first.job_title, &second.job_title)
    } else {
        (&first.company, &second.company)
    };

    let points: Vec<(&str, String, Ordering)> = CRITERIA
        .into_iter()
        .zip(read(first, sought).into_iter().zip(read(second, sought)))
        .map(|((topic, gap), ((x, x_rank), (y, y_rank)))| {
            let said = |text: Option<String>| text.unwrap_or_else(|| "non précisé".to_owned());
            let comment = format!("{a} : {}. {b} : {}.", said(x), said(y));
            (topic, comment, better(x_rank, y_rank, gap))
        })
        .collect();

    let won = |side: Ordering| -> Vec<String> {
        let kept = points.iter().filter(|(_, _, winner)| *winner == side);
        kept.map(|(topic, _, _)| topic.to_lowercase()).collect()
    };
    let (first_won, second_won) = (won(Ordering::Greater), won(Ordering::Less));
    let winner = first_won.len().cmp(&second_won.len());
    let summary = match winner {
        Ordering::Greater => format!("{a} se détache : {}.", first_won.join(", ")),
        Ordering::Less => format!("{b} se détache : {}.", second_won.join(", ")),
        Ordering::Equal => format!("Rien ne sépare vraiment {a} et {b}."),
    };

    let mut questions = Vec::new();
    for (name, offer) in [(a, first), (b, second)] {
        if offer.salary.is_none() {
            questions.push(format!("{name} : quelle est la fourchette de salaire ?"));
        }
        if offer.remote_policy.is_none() {
            questions.push(format!("{name} : combien de jours de télétravail ?"));
        }
    }
    questions.push(format!("{a} et {b} : quelles seraient mes missions ?"));

    json!({
        "points": points.iter().map(|(topic, comment, winner)| json!({
            "topic": topic, "comment": comment, "preferred": choice(*winner)
        })).collect::<Vec<_>>(),
        "preferred": choice(winner),
        "questions": questions,
        "summary": summary,
    })
}

/// Ce qu'une annonce dit de chaque critère, et le rang que cela lui donne : le
/// plus haut l'emporte. `None` quand elle n'en dit rien.
fn read(offer: &Application, sought: &[ContractType]) -> [(Option<String>, Option<i32>); 4] {
    let score = offer.match_analysis.as_ref().map(|read| read.score);
    let salary = offer.salary.as_deref();
    let (remote, contract) = (offer.remote_policy, offer.contract_type);
    [
        (score.map(|score| format!("{score} sur 100")), score),
        (salary.map(str::to_owned), salary.and_then(yearly_pay)),
        (
            remote.map(|policy| remote_label(policy).to_owned()),
            // Plus de télétravail laisse plus de choix.
            remote.map(|policy| match policy {
                RemotePolicy::Onsite => 0,
                RemotePolicy::Hybrid => 1,
                RemotePolicy::Remote => 2,
            }),
        ),
        (
            contract.map(|contract| contract_label(contract, Language::Fr).to_owned()),
            contract.map(|contract| i32::from(sought.contains(&contract))),
        ),
    ]
}

/// L'annonce du plus haut rang, si l'écart en vaut la peine. Si l'une n'en dit
/// rien, rien ne permet de préférer l'autre.
fn better(first: Option<i32>, second: Option<i32>, gap: i32) -> Ordering {
    match (first, second) {
        (Some(first), Some(second)) if (first - second).abs() >= gap => first.cmp(&second),
        _ => Ordering::Equal,
    }
}

fn choice(winner: Ordering) -> &'static str {
    match winner {
        Ordering::Greater => "first",
        Ordering::Less => "second",
        Ordering::Equal => "none",
    }
}

/// Plus haut montant annuel d'un salaire écrit librement : « 38-42 k€ »,
/// « 38 000 € à 42 000 € ». Rien pour un salaire au mois ou à la journée.
fn yearly_pay(salary: &str) -> Option<i32> {
    let text: String = salary
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .concat();
    let unit = if text.contains('k') { 1_000 } else { 1 };
    text.split(|c: char| !c.is_ascii_digit())
        .filter_map(|digits| digits.parse::<i32>().ok())
        .map(|amount| amount.saturating_mul(unit))
        .filter(|amount| (10_000..1_000_000).contains(amount))
        .max()
}

#[cfg(test)]
mod tests {
    use super::super::tests::{analysis, offer};
    use super::*;

    fn preferred(answer: &Value) -> Vec<&str> {
        let points = answer["points"].as_array().unwrap();
        points
            .iter()
            .map(|point| point["preferred"].as_str().unwrap())
            .collect()
    }

    #[test]
    fn the_demo_opinion_is_built_with_real_data() {
        let mut acme = offer(1, "Acme");
        acme.match_analysis = Some(analysis(82));
        acme.salary = Some("38-42 k€".to_owned());
        acme.remote_policy = Some(RemotePolicy::Hybrid);
        acme.contract_type = Some(ContractType::Cdi);
        let mut boreal = offer(2, "Boréal");
        boreal.match_analysis = Some(analysis(61));
        boreal.salary = Some("45 000 € brut par an".to_owned());
        boreal.contract_type = Some(ContractType::Cdd);

        let answer = compare(&acme, &boreal, &[ContractType::Cdi]);
        assert_eq!(preferred(&answer), ["first", "second", "none", "first"]);
        assert_eq!(answer["preferred"], "first");
        assert_eq!(
            answer["summary"],
            "Acme se détache : compatibilité, contrat."
        );
        assert_eq!(
            answer["points"][2]["comment"],
            "Acme : hybride. Boréal : non précisé."
        );
        assert_eq!(
            answer["questions"][0],
            "Boréal : combien de jours de télétravail ?"
        );
        assert_eq!(answer, compare(&acme, &boreal, &[ContractType::Cdi]));

        // Dans l'autre sens, l'avis est le même.
        let swapped = compare(&boreal, &acme, &[ContractType::Cdi]);
        assert_eq!(swapped["preferred"], "second");
        assert_eq!(swapped["summary"], answer["summary"]);
    }

    #[test]
    fn nothing_sets_two_similar_offers_apart() {
        let mut acme = offer(1, "Acme");
        acme.match_analysis = Some(analysis(70));
        let mut other = offer(2, "Acme");
        other.job_title = "Développeuse Go".to_owned();
        other.match_analysis = Some(analysis(72));

        let answer = compare(&acme, &other, &[]);
        assert_eq!(preferred(&answer), ["none"; 4]);
        assert_eq!(answer["preferred"], "none");
        assert_eq!(
            answer["summary"],
            "Rien ne sépare vraiment Développeuse backend et Développeuse Go."
        );
    }

    #[test]
    fn only_yearly_amounts_are_compared() {
        for (written, expected) in [
            ("38-42 k€", Some(42_000)),
            ("38 000 € à 42 000 €", Some(42_000)),
            ("45K€ + 13e mois", Some(45_000)),
            ("1 800 € brut par mois", None),
            ("500 € par jour", None),
            ("Selon profil", None),
        ] {
            assert_eq!(yearly_pay(written), expected, "{written}");
        }
    }
}
