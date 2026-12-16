//! Routage dynamique entre plusieurs modèles Gemini.
//!
//! En offre gratuite, chaque modèle a son propre quota (requêtes par minute et
//! par jour). Hublot essaie donc une liste ordonnée de modèles, du plus rapide
//! au plus lourd, et passe au suivant quand l'un d'eux est saturé, introuvable,
//! en panne ou trop lent.
//!
//! Un modèle qui vient d'échouer est mis « au repos » pour une clé donnée
//! (quelques secondes à quelques heures selon la cause) : les appels suivants
//! le sautent directement au lieu de perdre du temps sur un nouveau refus.
//! Cette mémoire est partagée par toutes les requêtes du processus.

use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::StatusCode;
use sha2::{Digest, Sha256};

/// Repos après un quota par minute épuisé (`429`).
pub const RATE_LIMIT_COOLDOWN: Duration = Duration::from_secs(60);
/// Repos après un quota journalier épuisé, ou un modèle sans quota gratuit.
pub const DAILY_QUOTA_COOLDOWN: Duration = Duration::from_secs(60 * 60);
/// Repos d'un modèle introuvable pour cette clé (`404`).
pub const UNAVAILABLE_COOLDOWN: Duration = Duration::from_secs(6 * 60 * 60);
/// Repos après une panne passagère de Google (`5xx`).
pub const SERVER_ERROR_COOLDOWN: Duration = Duration::from_secs(30);
/// Repos d'un modèle trop lent (délai par tentative dépassé).
pub const SLOW_COOLDOWN: Duration = Duration::from_secs(2 * 60);

/// Empreinte courte d'une clé API : sert d'identifiant dans la mémoire des
/// modèles au repos, sans jamais garder la clé elle-même.
pub fn key_fingerprint(api_key: &str) -> String {
    let digest = Sha256::digest(api_key.as_bytes());
    digest[..8]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Mémoire partagée des modèles au repos, par clé.
#[derive(Clone, Default)]
pub struct ModelCooldowns {
    until: Arc<Mutex<HashMap<(String, String), Instant>>>,
}

impl ModelCooldowns {
    /// Met `model` au repos pour la clé `key_id` pendant `duration`.
    pub fn rest(&self, key_id: &str, model: &str, duration: Duration) {
        let mut until = self.until.lock().unwrap_or_else(|err| err.into_inner());
        let now = Instant::now();
        until.retain(|_, end| *end > now);
        until.insert((key_id.to_owned(), model.to_owned()), now + duration);
    }

    /// Vrai si `model` est encore au repos pour la clé `key_id`.
    pub fn is_resting(&self, key_id: &str, model: &str) -> bool {
        let until = self.until.lock().unwrap_or_else(|err| err.into_inner());
        until
            .get(&(key_id.to_owned(), model.to_owned()))
            .is_some_and(|end| *end > Instant::now())
    }

    /// Modèles à essayer, dans l'ordre : ceux qui ne sont pas au repos.
    /// Si tous le sont, on les essaie quand même tous (mieux vaut un refus
    /// rapide de Google qu'une erreur sans avoir rien tenté).
    pub fn usable<'a>(&self, key_id: &str, models: &'a [String]) -> Vec<&'a str> {
        let ready: Vec<&str> = models
            .iter()
            .map(String::as_str)
            .filter(|model| !self.is_resting(key_id, model))
            .collect();
        if ready.is_empty() {
            models.iter().map(String::as_str).collect()
        } else {
            ready
        }
    }
}

impl fmt::Debug for ModelCooldowns {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let resting = self.until.lock().map(|until| until.len()).unwrap_or(0);
        f.debug_struct("ModelCooldowns")
            .field("resting", &resting)
            .finish()
    }
}

/// Décision après l'échec d'un modèle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fallback {
    /// Essayer le modèle suivant, et mettre celui-ci au repos (`ZERO` : pas
    /// de repos).
    NextModel { cooldown: Duration },
    /// Inutile d'essayer un autre modèle (requête refusée en tant que telle).
    Stop,
}

/// Choisit la suite à donner à une réponse d'erreur de Gemini.
pub fn after_http_error(status: StatusCode, body: &str) -> Fallback {
    match status {
        StatusCode::TOO_MANY_REQUESTS => {
            // Quota journalier (« PerDay ») ou modèle sans quota gratuit
            // (« limit: 0 ») : inutile de réessayer avant longtemps.
            let long = body.contains("PerDay") || body.contains("limit: 0");
            Fallback::NextModel {
                cooldown: if long {
                    DAILY_QUOTA_COOLDOWN
                } else {
                    RATE_LIMIT_COOLDOWN
                },
            }
        }
        // Modèle inconnu ou retiré pour cette clé.
        StatusCode::NOT_FOUND => Fallback::NextModel {
            cooldown: UNAVAILABLE_COOLDOWN,
        },
        // Option refusée par ce modèle (sortie structurée, voix…) : un autre
        // peut l'accepter. Pas de repos, car le refus peut aussi venir du
        // contenu de cette requête-là, pas du modèle.
        StatusCode::BAD_REQUEST => Fallback::NextModel {
            cooldown: Duration::ZERO,
        },
        status if status.is_server_error() => Fallback::NextModel {
            cooldown: SERVER_ERROR_COOLDOWN,
        },
        _ => Fallback::Stop,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn models(names: &[&str]) -> Vec<String> {
        names.iter().map(|name| (*name).to_owned()).collect()
    }

    #[test]
    fn a_resting_model_is_skipped_for_that_key_only() {
        let cooldowns = ModelCooldowns::default();
        let list = models(&["lite", "flash"]);
        cooldowns.rest("key-a", "lite", RATE_LIMIT_COOLDOWN);
        assert_eq!(cooldowns.usable("key-a", &list), vec!["flash"]);
        assert_eq!(cooldowns.usable("key-b", &list), vec!["lite", "flash"]);
    }

    #[test]
    fn all_models_are_tried_when_all_are_resting() {
        let cooldowns = ModelCooldowns::default();
        let list = models(&["lite", "flash"]);
        cooldowns.rest("key", "lite", RATE_LIMIT_COOLDOWN);
        cooldowns.rest("key", "flash", RATE_LIMIT_COOLDOWN);
        assert_eq!(cooldowns.usable("key", &list), vec!["lite", "flash"]);
    }

    #[test]
    fn a_rest_ends() {
        let cooldowns = ModelCooldowns::default();
        cooldowns.rest("key", "lite", Duration::ZERO);
        assert!(!cooldowns.is_resting("key", "lite"));
    }

    #[test]
    fn clones_share_the_same_memory() {
        let cooldowns = ModelCooldowns::default();
        cooldowns.clone().rest("key", "lite", DAILY_QUOTA_COOLDOWN);
        assert!(cooldowns.is_resting("key", "lite"));
    }

    #[test]
    fn quota_errors_move_to_the_next_model() {
        assert_eq!(
            after_http_error(StatusCode::TOO_MANY_REQUESTS, "RESOURCE_EXHAUSTED"),
            Fallback::NextModel {
                cooldown: RATE_LIMIT_COOLDOWN
            }
        );
        assert_eq!(
            after_http_error(
                StatusCode::TOO_MANY_REQUESTS,
                "quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier"
            ),
            Fallback::NextModel {
                cooldown: DAILY_QUOTA_COOLDOWN
            }
        );
        assert_eq!(
            after_http_error(StatusCode::NOT_FOUND, "models/x is not found"),
            Fallback::NextModel {
                cooldown: UNAVAILABLE_COOLDOWN
            }
        );
        assert_eq!(
            after_http_error(StatusCode::BAD_REQUEST, "responseJsonSchema unsupported"),
            Fallback::NextModel {
                cooldown: Duration::ZERO
            }
        );
        assert_eq!(
            after_http_error(StatusCode::SERVICE_UNAVAILABLE, "overloaded"),
            Fallback::NextModel {
                cooldown: SERVER_ERROR_COOLDOWN
            }
        );
        assert_eq!(after_http_error(StatusCode::CONFLICT, ""), Fallback::Stop);
    }

    #[test]
    fn the_fingerprint_hides_the_key() {
        let id = key_fingerprint("AIzaSecretKey");
        assert_eq!(id.len(), 16);
        assert!(!id.contains("Secret"));
        assert_eq!(id, key_fingerprint("AIzaSecretKey"));
        assert_ne!(id, key_fingerprint("AIzaOtherKey"));
    }
}
