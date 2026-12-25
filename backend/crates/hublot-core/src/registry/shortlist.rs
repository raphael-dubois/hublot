//! Présélection : les certifications du catalogue qui répondent le mieux aux
//! besoins d'une personne. L'IA choisit ensuite dans cette liste, et seulement
//! là. La qualité du conseil dépend donc d'abord de ce classement :
//!
//! - **les mots rares comptent plus que les mots courants** : pour « AFGSU
//!   niveau 2 », trouver « niveau 2 » ne suffit pas ;
//! - **à égalité, la plus répandue d'abord** : des 28 certifications d'anglais,
//!   celles que des centaines d'organismes préparent sont aussi les plus connues
//!   des recruteurs ;
//! - **chaque besoin a sa place** : la meilleure réponse à chacun, puis la
//!   deuxième… Sinon, l'anglais remplirait la liste à lui seul.

use std::collections::{HashMap, HashSet};

/// Taille de la liste donnée à l'IA.
pub const SHORTLIST_SIZE: usize = 40;
/// Réponses gardées pour un besoin, quand tous ses mots sont trouvés.
const COMPLETE_PER_NEED: usize = 8;
/// Réponses gardées quand seule une partie de ses mots est trouvée. Elles
/// passent après toutes les autres.
const PARTIAL_PER_NEED: usize = 3;
/// Part du besoin à retrouver, en tenant compte de la rareté des mots.
const MIN_COVERAGE: f64 = 0.5;
/// Nombre d'organismes à partir duquel la notoriété ne monte plus.
const WELL_KNOWN: f64 = 1_000.0;

/// Certification du catalogue, vue par la présélection.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Candidate {
    pub id: String,
    pub title: String,
    pub issuer: Option<String>,
    pub topics: Vec<String>,
    pub partners: i32,
    /// Racines françaises des mots du titre et des thèmes.
    pub roots: Vec<String>,
}

/// Ce que la personne cherche : une compétence, son métier, un thème de ce métier.
#[derive(Debug, Clone, PartialEq)]
pub struct Need {
    pub label: String,
    pub roots: Vec<String>,
}

/// Certification retenue, avec la position du besoin auquel elle répond.
#[derive(Debug, Clone, Copy)]
pub struct Pick<'a> {
    pub candidate: &'a Candidate,
    pub need: usize,
    /// Vrai si tous les mots du besoin y sont.
    pub is_complete: bool,
}

/// Rareté des mots dans le catalogue.
struct Rarity<'a> {
    seen: HashMap<&'a str, usize>,
    total: usize,
}

impl<'a> Rarity<'a> {
    fn of(catalogue: &'a [Candidate]) -> Self {
        let mut seen = HashMap::new();
        for root in catalogue.iter().flat_map(|candidate| &candidate.roots) {
            *seen.entry(root.as_str()).or_insert(0) += 1;
        }
        Self {
            seen,
            total: catalogue.len(),
        }
    }

    /// Poids d'un mot : presque nul s'il est partout, maximal s'il est inconnu.
    fn weight(&self, root: &str) -> f64 {
        let seen = self.seen.get(root).copied().unwrap_or(0);
        ((self.total as f64 + 1.0) / (seen as f64 + 0.5)).ln()
    }

    /// Part du besoin que la certification couvre, de 0 à 1.
    fn coverage(&self, need: &Need, candidate: &Candidate) -> f64 {
        let (mut found, mut total) = (0.0, 0.0);
        for root in &need.roots {
            let weight = self.weight(root);
            total += weight;
            if candidate.roots.contains(root) {
                found += weight;
            }
        }
        if total > 0.0 { found / total } else { 0.0 }
    }
}

/// Classe le catalogue pour ces besoins, les plus importants en premier.
pub fn shortlist<'a>(catalogue: &'a [Candidate], needs: &[Need]) -> Vec<Pick<'a>> {
    let rarity = Rarity::of(catalogue);
    // (partielle, rang pour ce besoin, position du besoin, certification) :
    // l'ordre de tri donne la première réponse à chaque besoin, puis la deuxième…
    let mut ranked: Vec<(bool, usize, usize, &Candidate)> = Vec::new();
    for (position, need) in needs.iter().enumerate() {
        let mut answers: Vec<(f64, f64, &Candidate)> = catalogue
            .iter()
            .map(|candidate| (rarity.coverage(need, candidate), candidate))
            .filter(|(coverage, _)| *coverage >= MIN_COVERAGE)
            .map(|(coverage, candidate)| {
                (
                    coverage,
                    coverage * coverage * (1.0 + renown(candidate)),
                    candidate,
                )
            })
            .collect();
        answers.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.2.id.cmp(&b.2.id)));
        let (mut complete, mut partial) = (0, 0);
        for (coverage, _, candidate) in answers {
            let is_partial = coverage < 0.999;
            let (rank, limit) = match is_partial {
                false => (&mut complete, COMPLETE_PER_NEED),
                true => (&mut partial, PARTIAL_PER_NEED),
            };
            if *rank < limit {
                ranked.push((is_partial, *rank, position, candidate));
                *rank += 1;
            }
        }
    }
    ranked.sort_by_key(|(is_partial, rank, need, _)| (*is_partial, *rank, *need));

    let mut kept = HashSet::new();
    ranked
        .into_iter()
        .filter(|(_, _, _, candidate)| kept.insert(candidate.id.as_str()))
        .map(|(is_partial, _, need, candidate)| Pick {
            candidate,
            need,
            is_complete: !is_partial,
        })
        .take(SHORTLIST_SIZE)
        .collect()
}

/// Notoriété, de 0 (aucun organisme) à 1. Le logarithme évite qu'une
/// certification très répandue écrase les autres.
fn renown(candidate: &Candidate) -> f64 {
    let partners = f64::from(candidate.partners.max(0));
    ((1.0 + partners).ln() / WELL_KNOWN.ln()).min(1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roots(words: &str) -> Vec<String> {
        words.split(' ').map(str::to_owned).collect()
    }

    fn candidate(id: &str, words: &str, partners: i32) -> Candidate {
        Candidate {
            id: id.to_owned(),
            title: words.to_owned(),
            issuer: None,
            topics: Vec::new(),
            partners,
            roots: roots(words),
        }
    }

    fn need(words: &str) -> Need {
        Need {
            label: words.to_owned(),
            roots: roots(words),
        }
    }

    fn ids(picks: &[Pick<'_>]) -> Vec<String> {
        picks.iter().map(|p| p.candidate.id.clone()).collect()
    }

    /// Un catalogue où « niveau » est banal et « anglais » très présent.
    fn catalogue() -> Vec<Candidate> {
        let mut all: Vec<Candidate> = (0..30)
            .map(|i| candidate(&format!("anglais-{i:02}"), "test anglais niveau", i))
            .collect();
        all.push(candidate("toeic", "toeic anglais", 800));
        all.push(candidate("caces-3", "caces r489 categorie 3", 950));
        all.push(candidate("caces-5", "caces r489 categorie 5", 930));
        all.push(candidate("palliatif", "soin palliatif patient", 0));
        all
    }

    #[test]
    fn every_need_gets_its_best_answer_first() {
        let catalogue = catalogue();
        let needs = [need("anglais"), need("caces r489"), need("soin palliatif")];
        let picks = shortlist(&catalogue, &needs);
        assert_eq!(ids(&picks)[..3], ["toeic", "caces-3", "palliatif"]);
        assert_eq!(picks[1].need, 1);
        // L'anglais ne prend pas toute la place.
        let english = ids(&picks)
            .iter()
            .filter(|id| id.contains("anglais"))
            .count();
        assert_eq!(english + 1, COMPLETE_PER_NEED);
    }

    #[test]
    fn a_common_word_is_not_an_answer() {
        let catalogue = catalogue();
        // « afgsu » est inconnu du catalogue : « niveau » seul ne suffit pas.
        assert!(shortlist(&catalogue, &[need("afgsu niveau")]).is_empty());
        assert!(shortlist(&catalogue, &[need("bientraitance")]).is_empty());
        assert!(shortlist(&catalogue, &[]).is_empty());
        let empty = Need {
            label: "…".to_owned(),
            roots: Vec::new(),
        };
        assert!(shortlist(&catalogue, &[empty]).is_empty());
    }

    #[test]
    fn partial_answers_come_last_and_nothing_appears_twice() {
        let catalogue = catalogue();
        let needs = [
            need("palliatif domicile soin"),
            need("caces r489 categorie 3"),
        ];
        let picks = shortlist(&catalogue, &needs);
        assert_eq!(ids(&picks), ["caces-3", "palliatif", "caces-5"]);

        let twice = shortlist(&catalogue, &[need("toeic"), need("anglais")]);
        let unique: HashSet<String> = ids(&twice).into_iter().collect();
        assert_eq!(unique.len(), twice.len());
        assert_eq!(twice[0].need, 0, "it answers the first need");
    }

    #[test]
    fn the_list_given_to_the_ai_is_bounded() {
        let many: Vec<Candidate> = (0..100)
            .map(|i| candidate(&format!("c{i}"), &format!("mot{}", i / 4), 1))
            .collect();
        let needs: Vec<Need> = (0..25).map(|i| need(&format!("mot{i}"))).collect();
        assert_eq!(shortlist(&many, &needs).len(), SHORTLIST_SIZE);
    }
}
