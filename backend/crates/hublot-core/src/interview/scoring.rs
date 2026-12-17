//! Grille de notation fixe du contrat, score global et verdict.
//!
//! L'IA note chaque critère de 0 à 100 ; le **backend** calcule lui-même le
//! score global (moyenne des critères) et le verdict (barème fixe). Ainsi un
//! modèle qui « gonflerait » son score global n'a aucun effet.

use crate::domain::interview::CriterionScore;
use crate::domain::{CriterionKey, MockKind};
use crate::messages::{criterion as label, verdict};

/// Critères évalués selon le type de simulation (ordre du contrat).
pub fn criteria_for(kind: MockKind) -> &'static [CriterionKey] {
    use CriterionKey::*;
    match kind {
        MockKind::Hr => &[
            Structure,
            Relevance,
            ConcreteExamples,
            Clarity,
            MotivationFit,
        ],
        MockKind::Technical => &[
            Structure,
            Relevance,
            ConcreteExamples,
            Clarity,
            TechnicalDepth,
        ],
        MockKind::Mixed => &[
            Structure,
            Relevance,
            ConcreteExamples,
            Clarity,
            TechnicalDepth,
            MotivationFit,
        ],
        MockKind::AnnualReview => &[Structure, ConcreteExamples, Clarity, Relevance],
        MockKind::SalaryNegotiation => &[Clarity, Relevance, Negotiation, ConcreteExamples],
    }
}

/// Libellé affiché d'un critère.
pub fn criterion_label(key: CriterionKey) -> &'static str {
    match key {
        CriterionKey::Structure => label::STRUCTURE,
        CriterionKey::Relevance => label::RELEVANCE,
        CriterionKey::ConcreteExamples => label::CONCRETE_EXAMPLES,
        CriterionKey::Clarity => label::CLARITY,
        CriterionKey::TechnicalDepth => label::TECHNICAL_DEPTH,
        CriterionKey::MotivationFit => label::MOTIVATION_FIT,
        CriterionKey::Negotiation => label::NEGOTIATION,
    }
}

/// Note donnée à un critère ou à une question que l'IA n'a pas évalués.
pub const NOT_EVALUATED_SCORE: i32 = 50;

/// Score global : moyenne arrondie des critères, bornée à 0–100.
pub fn overall_score(criteria: &[CriterionScore]) -> i32 {
    if criteria.is_empty() {
        return 0;
    }
    let sum: i32 = criteria.iter().map(|c| c.score.clamp(0, 100)).sum();
    let count = criteria.len() as f64;
    (f64::from(sum) / count).round() as i32
}

/// Verdict selon le barème fixe : ≥ 80, ≥ 65, ≥ 50, sinon.
pub fn verdict(score: i32) -> &'static str {
    match score {
        80.. => verdict::READY,
        65..=79 => verdict::ALMOST_READY,
        50..=64 => verdict::MORE_PRACTICE,
        _ => verdict::PRIORITY_WORK,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scores(values: &[i32]) -> Vec<CriterionScore> {
        values
            .iter()
            .map(|score| CriterionScore {
                key: CriterionKey::Clarity,
                label: String::new(),
                score: *score,
                comment: String::new(),
            })
            .collect()
    }

    #[test]
    fn overall_score_is_the_rounded_mean() {
        assert_eq!(overall_score(&scores(&[65, 70, 80])), 72);
        assert_eq!(overall_score(&scores(&[50, 51])), 51);
        assert_eq!(overall_score(&scores(&[])), 0);
        // Des notes hors bornes sont ramenées dans 0–100.
        assert_eq!(overall_score(&scores(&[150, -20])), 50);
    }

    #[test]
    fn verdict_follows_the_fixed_scale() {
        assert_eq!(verdict(100), "Prêt pour le jour J");
        assert_eq!(verdict(80), "Prêt pour le jour J");
        assert_eq!(verdict(79), "Prêt, avec quelques ajustements");
        assert_eq!(verdict(65), "Prêt, avec quelques ajustements");
        assert_eq!(verdict(64), "Encore un peu d'entraînement");
        assert_eq!(verdict(50), "Encore un peu d'entraînement");
        assert_eq!(verdict(49), "À retravailler en priorité");
        assert_eq!(verdict(0), "À retravailler en priorité");
    }

    #[test]
    fn criteria_grid_matches_the_contract() {
        assert_eq!(criteria_for(MockKind::Hr).len(), 5);
        assert_eq!(criteria_for(MockKind::Mixed).len(), 6);
        assert!(!criteria_for(MockKind::Mixed).contains(&CriterionKey::Negotiation));
        assert!(criteria_for(MockKind::SalaryNegotiation).contains(&CriterionKey::Negotiation));
        assert_eq!(
            criterion_label(CriterionKey::Structure),
            "Structure (méthode STAR)"
        );
    }
}
