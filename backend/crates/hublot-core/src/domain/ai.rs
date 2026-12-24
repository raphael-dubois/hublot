//! Réglages IA de l'utilisateur (`AiSettings` du contrat).

use serde::{Deserialize, Serialize};

use crate::domain::enums::AiProviderKind;

/// Réponse de `GET /api/ai/settings`.
#[derive(Debug, Clone, Serialize)]
pub struct AiSettings {
    pub provider: AiProviderKind,
    pub has_own_key: bool,
    /// Les 4 derniers caractères de la clé personnelle : jamais la clé entière.
    pub key_last4: Option<String>,
    /// Toujours `false` sur le web (IA locale réservée à l'app desktop).
    pub local_available: bool,
    /// Vrai quand les réponses IA de cet utilisateur sont simulées (mode
    /// démo, développement uniquement, et seulement sans clé personnelle).
    pub mock_mode: bool,
    /// L'interface lance l'IA sans clic : analyse des annonces, comparaisons…
    pub auto_analysis: bool,
}

/// Corps de `PATCH /api/ai/settings`.
#[derive(Debug, Default, Deserialize)]
pub struct AiSettingsPatch {
    #[serde(default)]
    pub auto_analysis: Option<bool>,
}

/// Corps de `PUT /api/ai/settings`.
#[derive(Debug, Default, Deserialize)]
pub struct AiSettingsInput {
    pub provider: Option<AiProviderKind>,
    #[serde(default)]
    pub api_key: Option<String>,
}

/// Les 4 derniers caractères d'une clé, pour l'afficher sans la révéler.
pub fn last4(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn last4_never_reveals_more() {
        assert_eq!(last4("AIzaSyABCDEF1234"), "1234");
        assert_eq!(last4("ab"), "ab");
    }
}
