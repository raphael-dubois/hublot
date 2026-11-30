//! Personnages fictifs qui mènent les simulations, un par type d'entretien.
//!
//! Chaque personnage a une voix Gemini différente. Les noms de voix sont des
//! constantes faciles à modifier (liste officielle des voix « prebuilt » :
//! Kore, Puck, Charon, Aoede, Leda, Iapetus…).

use crate::domain::interview::Interviewer;
use crate::domain::{Language, MockKind};

/// Personnage de recruteur IA.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Persona {
    pub name: &'static str,
    pub role_fr: &'static str,
    pub role_en: &'static str,
    /// Voix de synthèse Gemini (`prebuiltVoiceConfig.voiceName`).
    pub voice: &'static str,
}

/// Entretien RH : chargée de recrutement.
pub const HR: Persona = Persona {
    name: "Claire",
    role_fr: "Chargée de recrutement",
    role_en: "Recruiter",
    voice: "Aoede",
};

/// Entretien technique : lead développeur.
pub const TECHNICAL: Persona = Persona {
    name: "Thomas",
    role_fr: "Lead développeur",
    role_en: "Lead developer",
    voice: "Charon",
};

/// Entretien mixte : responsable d'équipe (questions RH et techniques).
pub const MIXED: Persona = Persona {
    name: "Nadia",
    role_fr: "Responsable d'équipe",
    role_en: "Team manager",
    voice: "Kore",
};

/// Entretien annuel : manager de la personne salariée.
pub const ANNUAL_REVIEW: Persona = Persona {
    name: "Marc",
    role_fr: "Manager",
    role_en: "Manager",
    voice: "Iapetus",
};

/// Négociation salariale : directrice des ressources humaines.
pub const SALARY_NEGOTIATION: Persona = Persona {
    name: "Isabelle",
    role_fr: "Directrice des ressources humaines",
    role_en: "HR director",
    voice: "Leda",
};

/// Personnage associé à un type de simulation.
pub fn persona(kind: MockKind) -> &'static Persona {
    match kind {
        MockKind::Hr => &HR,
        MockKind::Technical => &TECHNICAL,
        MockKind::Mixed => &MIXED,
        MockKind::AnnualReview => &ANNUAL_REVIEW,
        MockKind::SalaryNegotiation => &SALARY_NEGOTIATION,
    }
}

/// Objet `Interviewer` du contrat, dans la langue de l'entretien.
pub fn interviewer(kind: MockKind, language: Language) -> Interviewer {
    let persona = persona(kind);
    Interviewer {
        name: persona.name.to_owned(),
        role: match language {
            Language::Fr => persona.role_fr,
            Language::En => persona.role_en,
        }
        .to_owned(),
    }
}

/// Vrai pour les simulations destinées à une personne déjà en poste.
pub fn is_employee_kind(kind: MockKind) -> bool {
    matches!(kind, MockKind::AnnualReview | MockKind::SalaryNegotiation)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_has_a_distinct_voice() {
        let voices: std::collections::HashSet<&str> =
            MockKind::ALL.iter().map(|k| persona(*k).voice).collect();
        assert_eq!(voices.len(), MockKind::ALL.len());
        assert_eq!(
            interviewer(MockKind::Hr, Language::Fr).role,
            "Chargée de recrutement"
        );
    }
}
