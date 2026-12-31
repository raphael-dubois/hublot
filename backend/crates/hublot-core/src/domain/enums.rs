//! Énumérations du contrat (section 2), toutes sérialisées en `snake_case`.
//!
//! Chaque énumération est déclarée avec la macro [`text_enum!`] qui génère :
//! la sérialisation serde, `as_str()`, `FromStr`, `Display` et la liste `ALL`.
//! En base, elles sont stockées en `text` (voir `repo::pg_types`).

use std::fmt;

/// Valeur textuelle inconnue pour une énumération.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("unknown {type_name} value `{value}`")]
pub struct UnknownVariant {
    pub type_name: &'static str,
    pub value: String,
}

/// Déclare une énumération « texte » : `Variante => "valeur_json"`.
macro_rules! text_enum {
    (
        $(#[$meta:meta])*
        pub enum $name:ident {
            $( $(#[$vmeta:meta])* $variant:ident => $text:literal ),+ $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
        pub enum $name {
            $( $(#[$vmeta])* #[serde(rename = $text)] $variant ),+
        }

        impl $name {
            /// Toutes les valeurs, dans l'ordre du contrat.
            pub const ALL: &'static [$name] = &[ $( $name::$variant ),+ ];

            /// Valeur textuelle (identique au JSON et à la base).
            pub fn as_str(self) -> &'static str {
                match self {
                    $( $name::$variant => $text ),+
                }
            }
        }

        impl std::str::FromStr for $name {
            type Err = UnknownVariant;

            fn from_str(value: &str) -> Result<Self, Self::Err> {
                match value {
                    $( $text => Ok($name::$variant), )+
                    _ => Err(UnknownVariant {
                        type_name: stringify!($name),
                        value: value.to_owned(),
                    }),
                }
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(self.as_str())
            }
        }
    };
}

text_enum! {
    /// Situation professionnelle de l'utilisateur.
    pub enum Situation {
        Student => "student",
        JobSeeking => "job_seeking",
        Employed => "employed",
        CareerChange => "career_change",
    }
}

text_enum! {
    /// Type de contrat recherché ou proposé.
    pub enum ContractType {
        Cdi => "cdi",
        Cdd => "cdd",
        Internship => "internship",
        Apprenticeship => "apprenticeship",
        Freelance => "freelance",
        Other => "other",
    }
}

text_enum! {
    /// Niveau d'expérience déclaré.
    pub enum ExperienceLevel {
        None => "none",
        Junior => "junior",
        Intermediate => "intermediate",
        Senior => "senior",
    }
}

text_enum! {
    /// Étape d'une candidature (colonnes du kanban).
    pub enum ApplicationStatus {
        Wishlist => "wishlist",
        Applied => "applied",
        Interview => "interview",
        Offer => "offer",
        Rejected => "rejected",
        Accepted => "accepted",
    }
}

text_enum! {
    /// Origine de l'offre.
    pub enum ApplicationSource {
        Linkedin => "linkedin",
        Indeed => "indeed",
        WelcomeToTheJungle => "welcome_to_the_jungle",
        CompanySite => "company_site",
        Referral => "referral",
        Other => "other",
    }
}

text_enum! {
    /// Politique de télétravail.
    pub enum RemotePolicy {
        Onsite => "onsite",
        Hybrid => "hybrid",
        Remote => "remote",
    }
}

text_enum! {
    /// Catégorie d'une note du journal de bord.
    pub enum NoteKind {
        WorkJournal => "work_journal",
        InterviewPrep => "interview_prep",
        Application => "application",
        General => "general",
    }
}

text_enum! {
    /// Type d'un entretien réel déclaré.
    pub enum RealInterviewKind {
        Hr => "hr",
        Technical => "technical",
        Manager => "manager",
        CaseStudy => "case_study",
        Other => "other",
    }
}

text_enum! {
    /// Issue d'un entretien réel.
    pub enum RealInterviewOutcome {
        Pending => "pending",
        NextRound => "next_round",
        Rejected => "rejected",
        Offer => "offer",
    }
}

text_enum! {
    /// Type de simulation d'entretien.
    pub enum MockKind {
        Hr => "hr",
        Technical => "technical",
        Mixed => "mixed",
        AnnualReview => "annual_review",
        SalaryNegotiation => "salary_negotiation",
    }
}

text_enum! {
    /// Difficulté d'une simulation (ton, relances, exigence de la notation).
    pub enum MockDifficulty {
        Easy => "easy",
        Standard => "standard",
        Hard => "hard",
    }
}

text_enum! {
    /// État d'une simulation.
    pub enum MockStatus {
        InProgress => "in_progress",
        Completed => "completed",
        Abandoned => "abandoned",
    }
}

text_enum! {
    /// Fournisseur d'IA choisi par l'utilisateur.
    ///
    /// `Local` est réservé à la future application desktop (IA locale) :
    /// il existe dans le domaine mais il est refusé sur le web.
    pub enum AiProviderKind {
        OwnKey => "own_key",
        Local => "local",
    }
}

text_enum! {
    /// Langue d'un entretien (et des prompts envoyés à l'IA).
    pub enum Language {
        Fr => "fr",
        En => "en",
    }
}

text_enum! {
    /// Critère de la grille d'évaluation des simulations.
    pub enum CriterionKey {
        Structure => "structure",
        Relevance => "relevance",
        ConcreteExamples => "concrete_examples",
        Clarity => "clarity",
        TechnicalDepth => "technical_depth",
        MotivationFit => "motivation_fit",
        Negotiation => "negotiation",
    }
}

text_enum! {
    /// Mode de réponse à une question de simulation (`Turn.answer_mode`).
    pub enum AnswerMode {
        Voice => "voice",
        Text => "text",
    }
}

text_enum! {
    /// Auteur d'un message échangé avec Hublot AI, l'assistant.
    pub enum AssistantRole {
        User => "user",
        Assistant => "assistant",
    }
}

text_enum! {
    /// Page de l'application ouverte quand la personne écrit à Hublot.
    pub enum AssistantPage {
        Dashboard => "dashboard",
        Offers => "offers",
        Applications => "applications",
        Application => "application",
        Comparison => "comparison",
        Journal => "journal",
        Memory => "memory",
        Skills => "skills",
        Interviews => "interviews",
        InterviewResults => "interview_results",
        Settings => "settings",
        Other => "other",
    }
}

text_enum! {
    /// Avancement d'une compétence dans le suivi de la personne.
    pub enum SkillStatus {
        ToLearn => "to_learn",
        Learning => "learning",
        Acquired => "acquired",
        Ignored => "ignored",
    }
}

text_enum! {
    /// Poids d'une compétence dans une annonce.
    pub enum SkillImportance {
        Required => "required",
        NiceToHave => "nice_to_have",
    }
}

text_enum! {
    /// Origine d'une certification du catalogue.
    pub enum CertificationSource {
        FranceCompetences => "france_competences",
        Hublot => "hublot",
    }
}

text_enum! {
    /// Place d'une certification dans le parcours de la personne.
    pub enum CertificationStatus {
        Suggested => "suggested",
        Planned => "planned",
        Passed => "passed",
        Dismissed => "dismissed",
    }
}

text_enum! {
    /// Message prêt à envoyer pour une candidature.
    pub enum MessageKind {
        CoverLetter => "cover_letter",
        FollowUp => "follow_up",
        ThankYou => "thank_you",
    }
}

text_enum! {
    /// Action utile proposée en ouvrant Hublot.
    pub enum PriorityKind {
        FollowUp => "follow_up",
        InterviewPrep => "interview_prep",
        ThankYou => "thank_you",
        Skill => "skill",
        Apply => "apply",
        Offers => "offers",
        Profile => "profile",
    }
}

text_enum! {
    /// Recherche d'offres pour un compte. Le service utilisé n'est gratuit que
    /// pour un usage personnel : elle est réservée à qui a installé Hublot.
    pub enum JobSearchAccess {
        Open => "open",
        Reserved => "reserved",
        Off => "off",
    }
}

text_enum! {
    /// Site d'emploi que la personne peut choisir pour sa recherche.
    pub enum JobSite {
        Linkedin => "linkedin",
        HelloWork => "hellowork",
        WelcomeToTheJungle => "welcome_to_the_jungle",
        Cadremploi => "cadremploi",
        JobTeaser => "jobteaser",
        FreeWork => "free_work",
        PublicService => "public_service",
        Eures => "eures",
        LaBonneAlternance => "la_bonne_alternance",
        /// Page de recrutement d'un employeur.
        Employer => "company_site",
        Other => "other",
    }
}

text_enum! {
    /// Sujet d'une notification.
    pub enum NotificationKind {
        NewOffers => "new_offers",
    }
}

text_enum! {
    /// Où en est une recherche proposée par un agent.
    pub enum ProposalState {
        /// La personne n'a pas répondu.
        Waiting => "waiting",
        Accepted => "accepted",
        Refused => "refused",
        /// Sans réponse, et la recherche a changé depuis. Calculé à la lecture, jamais
        /// écrit en base.
        Outdated => "outdated",
    }
}

text_enum! {
    /// Où en sont les alertes par e-mail d'un compte.
    pub enum EmailAlertStatus {
        Off => "off",
        /// Un code est parti : la personne doit le recopier.
        Pending => "pending",
        On => "on",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_values_match_the_contract() {
        assert_eq!(
            serde_json::to_string(&ApplicationSource::WelcomeToTheJungle).unwrap(),
            "\"welcome_to_the_jungle\""
        );
        assert_eq!(
            serde_json::from_str::<MockKind>("\"salary_negotiation\"").unwrap(),
            MockKind::SalaryNegotiation
        );
        assert!(serde_json::from_str::<ApplicationStatus>("\"unknown\"").is_err());
    }

    #[test]
    fn from_str_round_trips_every_value() {
        for status in ApplicationStatus::ALL {
            assert_eq!(status.as_str().parse::<ApplicationStatus>(), Ok(*status));
        }
        assert!("Cdi".parse::<ContractType>().is_err());
    }
}
