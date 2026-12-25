//! Libellés français des énumérations, les mêmes que dans l'interface
//! (`frontend/src/lib/labels.ts`).

use crate::domain::{
    ApplicationSource, ApplicationStatus, CertificationStatus, ContractType, RemotePolicy,
    SkillStatus,
};

pub fn skill_status(status: SkillStatus) -> &'static str {
    match status {
        SkillStatus::ToLearn => "À développer",
        SkillStatus::Learning => "En cours",
        SkillStatus::Acquired => "Acquise",
        SkillStatus::Ignored => "Écartée",
    }
}

pub fn certification_status(status: CertificationStatus) -> &'static str {
    match status {
        CertificationStatus::Suggested => "Conseillée",
        CertificationStatus::Planned => "Prévue",
        CertificationStatus::Passed => "Obtenue",
        CertificationStatus::Dismissed => "Écartée",
    }
}

pub fn application_status(status: ApplicationStatus) -> &'static str {
    match status {
        ApplicationStatus::Wishlist => "À postuler",
        ApplicationStatus::Applied => "Envoyée",
        ApplicationStatus::Interview => "Entretien",
        ApplicationStatus::Offer => "Offre",
        ApplicationStatus::Rejected => "Sans suite",
        ApplicationStatus::Accepted => "Acceptée",
    }
}

pub fn contract_type(contract: ContractType) -> &'static str {
    match contract {
        ContractType::Cdi => "CDI",
        ContractType::Cdd => "CDD",
        ContractType::Internship => "Stage",
        ContractType::Apprenticeship => "Alternance",
        ContractType::Freelance => "Freelance",
        ContractType::Other => "Autre",
    }
}

pub fn remote_policy(policy: RemotePolicy) -> &'static str {
    match policy {
        RemotePolicy::Onsite => "Sur site",
        RemotePolicy::Hybrid => "Hybride",
        RemotePolicy::Remote => "Télétravail complet",
    }
}

pub fn application_source(source: ApplicationSource) -> &'static str {
    match source {
        ApplicationSource::Linkedin => "LinkedIn",
        ApplicationSource::Indeed => "Indeed",
        ApplicationSource::WelcomeToTheJungle => "Welcome to the Jungle",
        ApplicationSource::CompanySite => "Site de l'entreprise",
        ApplicationSource::Referral => "Recommandation",
        ApplicationSource::Other => "Autre",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vérifie que l'interface donne les mêmes libellés à la même énumération.
    fn assert_same<T: Copy + std::fmt::Display>(
        interface: &str,
        constant: &str,
        values: &[T],
        label: fn(T) -> &'static str,
    ) {
        let start = interface
            .find(&format!("export const {constant}:"))
            .unwrap_or_else(|| panic!("{constant} is missing from labels.ts"));
        let block = interface[start..].split("};").next().unwrap();
        for value in values {
            let label = label(*value);
            let found = [
                format!("  {value}: '{label}',"),
                format!("  {value}: \"{label}\","),
            ]
            .iter()
            .any(|line| block.contains(line.as_str()));
            assert!(found, "{constant}: {value} is not « {label} »");
        }
    }

    /// Un libellé changé d'un seul côté fait échouer ce test.
    #[test]
    fn labels_match_the_interface() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../frontend/src/lib/labels.ts"
        );
        let ts = std::fs::read_to_string(path).unwrap();
        assert_same(&ts, "skillStatusLabels", SkillStatus::ALL, skill_status);
        assert_same(
            &ts,
            "certificationStatusLabels",
            CertificationStatus::ALL,
            certification_status,
        );
        assert_same(
            &ts,
            "applicationStatusLabels",
            ApplicationStatus::ALL,
            application_status,
        );
        assert_same(&ts, "contractTypeLabels", ContractType::ALL, contract_type);
        assert_same(&ts, "remotePolicyLabels", RemotePolicy::ALL, remote_policy);
        assert_same(
            &ts,
            "applicationSourceLabels",
            ApplicationSource::ALL,
            application_source,
        );
    }
}
