//! Configuration de l'API, lue depuis les variables d'environnement.
//!
//! Toutes les variables sont documentées dans `backend/.env.example`.
//! Les noms des modèles Gemini ne sont écrits **qu'ici** (valeurs par défaut)
//! et dans `.env.example` : ils changent souvent, on ne les code pas ailleurs.

use std::fmt;
use std::net::{IpAddr, Ipv4Addr};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;

/// Modèles texte multimodaux (acceptent l'audio), dans l'ordre d'essai :
/// les Flash-Lite d'abord, rapides et au quota gratuit le plus large, puis le
/// Flash complet en dernier recours (quota gratuit très bas).
pub const DEFAULT_GEMINI_TEXT_MODEL: &str =
    "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash";
/// Modèles de synthèse vocale, dans l'ordre d'essai (le plus léger d'abord).
pub const DEFAULT_GEMINI_TTS_MODEL: &str =
    "gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-2.5-flash-preview-tts";
/// URL de redirection LinkedIn par défaut (passe par le proxy Vite).
pub const DEFAULT_LINKEDIN_REDIRECT_URI: &str = "http://localhost:5173/api/auth/linkedin/callback";

/// Clé de chiffrement de **développement uniquement** (32 octets), utilisée
/// quand `ENCRYPTION_KEY` est vide hors production. Elle est publique (dans
/// le dépôt) : elle ne protège donc rien, d'où l'avertissement au démarrage.
const DEV_ENCRYPTION_KEY: [u8; 32] = *b"hublot-dev-only-encryption-key!!";

/// Environnement d'exécution (`APP_ENV`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Development,
    Production,
}

/// Paramètres OAuth de l'application LinkedIn (absents = LinkedIn désactivé).
#[derive(Clone)]
pub struct LinkedInConfig {
    pub client_id: String,
    pub client_secret: String,
    pub redirect_uri: String,
}

/// Configuration complète de l'API.
#[derive(Clone)]
pub struct Config {
    pub app_env: AppEnv,
    pub api_host: IpAddr,
    pub api_port: u16,
    pub database_url: String,
    /// Sans `/` final, par exemple `http://localhost:5173`.
    pub frontend_url: String,
    pub session_ttl_days: i64,
    pub encryption_key: [u8; 32],
    /// Vrai quand la clé de développement fixe est utilisée.
    pub using_dev_encryption_key: bool,
    /// Mode démo IA (`AI_DEMO_MODE`) : sans clé personnelle, les réponses
    /// sont simulées (MockProvider). Développement et tests uniquement.
    pub ai_demo_mode: bool,
    /// Modèles texte, dans l'ordre d'essai (jamais vide).
    pub gemini_text_model: Vec<String>,
    /// Modèles de synthèse vocale, dans l'ordre d'essai (jamais vide).
    pub gemini_tts_model: Vec<String>,
    pub linkedin: Option<LinkedInConfig>,
}

/// Variable absente ou invalide : l'API refuse de démarrer.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("{0} is required")]
    Missing(&'static str),
    #[error("{name} is invalid: {reason}")]
    Invalid { name: &'static str, reason: String },
}

impl Config {
    /// Lit la configuration depuis l'environnement du processus.
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Lit la configuration via une fonction de recherche (utile pour les tests).
    /// Une variable vide est traitée comme absente.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let get = |key: &str| {
            lookup(key)
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
        };

        let app_env = match get("APP_ENV").as_deref() {
            None | Some("development") | Some("dev") | Some("test") => AppEnv::Development,
            Some("production") | Some("prod") => AppEnv::Production,
            Some(other) => {
                return Err(ConfigError::Invalid {
                    name: "APP_ENV",
                    reason: format!("unknown value `{other}` (expected development or production)"),
                });
            }
        };

        let api_host = parse_or("API_HOST", get("API_HOST"), IpAddr::V4(Ipv4Addr::LOCALHOST))?;
        let api_port = parse_or("API_PORT", get("API_PORT"), 8080u16)?;
        let database_url = get("DATABASE_URL").ok_or(ConfigError::Missing("DATABASE_URL"))?;
        let frontend_url = get("FRONTEND_URL")
            .unwrap_or_else(|| "http://localhost:5173".to_owned())
            .trim_end_matches('/')
            .to_owned();
        let session_ttl_days = parse_or("SESSION_TTL_DAYS", get("SESSION_TTL_DAYS"), 30i64)?;
        if !(1..=365).contains(&session_ttl_days) {
            return Err(ConfigError::Invalid {
                name: "SESSION_TTL_DAYS",
                reason: "must be between 1 and 365".to_owned(),
            });
        }

        let (encryption_key, using_dev_encryption_key) = match get("ENCRYPTION_KEY") {
            Some(encoded) => (decode_encryption_key(&encoded)?, false),
            None if app_env == AppEnv::Production => {
                return Err(ConfigError::Missing("ENCRYPTION_KEY"));
            }
            None => (DEV_ENCRYPTION_KEY, true),
        };

        // Hublot n'héberge pas d'IA : chacun utilise sa propre clé Gemini. Les
        // réponses simulées servent seulement au développement et aux tests,
        // et ne doivent jamais remplacer la vraie IA en production.
        let ai_demo_mode = parse_or(
            "AI_DEMO_MODE",
            get("AI_DEMO_MODE"),
            app_env == AppEnv::Development,
        )?;
        if ai_demo_mode && app_env == AppEnv::Production {
            return Err(ConfigError::Invalid {
                name: "AI_DEMO_MODE",
                reason: "simulated AI answers are not allowed in production".to_owned(),
            });
        }

        let linkedin = match get("LINKEDIN_CLIENT_ID") {
            None => None,
            Some(client_id) => Some(LinkedInConfig {
                client_id,
                client_secret: get("LINKEDIN_CLIENT_SECRET")
                    .ok_or(ConfigError::Missing("LINKEDIN_CLIENT_SECRET"))?,
                redirect_uri: get("LINKEDIN_REDIRECT_URI")
                    .unwrap_or_else(|| DEFAULT_LINKEDIN_REDIRECT_URI.to_owned()),
            }),
        };

        Ok(Self {
            app_env,
            api_host,
            api_port,
            database_url,
            frontend_url,
            session_ttl_days,
            encryption_key,
            using_dev_encryption_key,
            ai_demo_mode,
            gemini_text_model: model_list(get("GEMINI_TEXT_MODEL"), DEFAULT_GEMINI_TEXT_MODEL),
            gemini_tts_model: model_list(get("GEMINI_TTS_MODEL"), DEFAULT_GEMINI_TTS_MODEL),
            linkedin,
        })
    }

    /// Vrai en production (cookies `Secure`, clé de chiffrement obligatoire).
    pub fn is_production(&self) -> bool {
        self.app_env == AppEnv::Production
    }

    /// Mode démo IA : réponses simulées pour qui n'a pas de clé personnelle.
    pub fn ai_mock_mode(&self) -> bool {
        self.ai_demo_mode
    }
}

/// Lit une liste de modèles séparés par des virgules (« a, b ,c »), sans
/// doublon ni entrée vide ; une valeur absente ou vide donne la liste par
/// défaut. Un seul nom reste accepté, comme avant.
fn model_list(value: Option<String>, default: &str) -> Vec<String> {
    let parse = |raw: &str| {
        let mut models: Vec<String> = Vec::new();
        for model in raw
            .split(',')
            .map(str::trim)
            .filter(|model| !model.is_empty())
        {
            if !models.iter().any(|known| known == model) {
                models.push(model.to_owned());
            }
        }
        models
    };
    let models = value.as_deref().map(parse).unwrap_or_default();
    if models.is_empty() {
        parse(default)
    } else {
        models
    }
}

/// N'affiche jamais les secrets (clé de chiffrement, secret LinkedIn,
/// mot de passe contenu dans `DATABASE_URL`).
impl fmt::Debug for Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Config")
            .field("app_env", &self.app_env)
            .field("api_host", &self.api_host)
            .field("api_port", &self.api_port)
            .field("frontend_url", &self.frontend_url)
            .field("session_ttl_days", &self.session_ttl_days)
            .field("using_dev_encryption_key", &self.using_dev_encryption_key)
            .field("ai_mock_mode", &self.ai_mock_mode())
            .field("gemini_text_model", &self.gemini_text_model)
            .field("gemini_tts_model", &self.gemini_tts_model)
            .field("linkedin_enabled", &self.linkedin.is_some())
            .finish_non_exhaustive()
    }
}

fn parse_or<T: std::str::FromStr>(
    name: &'static str,
    raw: Option<String>,
    default: T,
) -> Result<T, ConfigError> {
    match raw {
        None => Ok(default),
        Some(value) => value.parse().map_err(|_| ConfigError::Invalid {
            name,
            reason: format!("cannot parse `{value}`"),
        }),
    }
}

fn decode_encryption_key(encoded: &str) -> Result<[u8; 32], ConfigError> {
    let bytes = BASE64.decode(encoded).map_err(|_| ConfigError::Invalid {
        name: "ENCRYPTION_KEY",
        reason: "must be base64 (generate one with `openssl rand -base64 32`)".to_owned(),
    })?;
    bytes.try_into().map_err(|_| ConfigError::Invalid {
        name: "ENCRYPTION_KEY",
        reason: "must decode to exactly 32 bytes".to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn config_from(pairs: &[(&str, &str)]) -> Result<Config, ConfigError> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        Config::from_lookup(|key| map.get(key).cloned())
    }

    #[test]
    fn empty_values_fall_back_to_defaults() {
        let config = config_from(&[
            ("DATABASE_URL", "postgres://localhost/hublot"),
            ("AI_DEMO_MODE", ""),
            ("LINKEDIN_CLIENT_ID", ""),
        ])
        .unwrap();
        assert!(config.ai_mock_mode());
        assert!(config.linkedin.is_none());
        assert!(config.using_dev_encryption_key);
        assert_eq!(config.gemini_text_model[0], "gemini-3.5-flash-lite");
        assert_eq!(config.gemini_text_model.len(), 3);
        assert_eq!(config.gemini_tts_model[0], "gemini-3.8-flash-lite-tts");
        assert_eq!(config.api_port, 8080);
    }

    #[test]
    fn model_lists_accept_one_or_several_names() {
        assert_eq!(
            model_list(Some(" lite , flash,,lite ".into()), "x"),
            ["lite", "flash"]
        );
        assert_eq!(
            model_list(Some("gemini-3.8-flash".into()), "x"),
            ["gemini-3.8-flash"]
        );
        assert_eq!(model_list(Some(" , ".into()), "a,b"), ["a", "b"]);
        assert_eq!(model_list(None, "a,b"), ["a", "b"]);
    }

    #[test]
    fn production_requires_an_encryption_key() {
        let err = config_from(&[
            ("APP_ENV", "production"),
            ("DATABASE_URL", "postgres://localhost/hublot"),
        ])
        .unwrap_err();
        assert!(matches!(err, ConfigError::Missing("ENCRYPTION_KEY")));
    }

    #[test]
    fn encryption_key_must_be_32_bytes() {
        let err = config_from(&[
            ("DATABASE_URL", "postgres://localhost/hublot"),
            ("ENCRYPTION_KEY", "c2hvcnQ="),
        ])
        .unwrap_err();
        assert!(matches!(
            err,
            ConfigError::Invalid {
                name: "ENCRYPTION_KEY",
                ..
            }
        ));
    }

    #[test]
    fn demo_mode_is_on_in_development_and_off_in_production() {
        let dev = config_from(&[("DATABASE_URL", "postgres://localhost/hublot")]).unwrap();
        assert!(dev.ai_mock_mode());
        let dev_real = config_from(&[
            ("DATABASE_URL", "postgres://localhost/hublot"),
            ("AI_DEMO_MODE", "false"),
        ])
        .unwrap();
        assert!(!dev_real.ai_mock_mode());
        let prod = config_from(&[
            ("APP_ENV", "production"),
            ("DATABASE_URL", "postgres://localhost/hublot"),
            (
                "ENCRYPTION_KEY",
                "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
            ),
        ])
        .unwrap();
        assert!(!prod.ai_mock_mode());
    }

    #[test]
    fn production_refuses_the_demo_mode() {
        let err = config_from(&[
            ("APP_ENV", "production"),
            ("DATABASE_URL", "postgres://localhost/hublot"),
            (
                "ENCRYPTION_KEY",
                "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
            ),
            ("AI_DEMO_MODE", "true"),
        ])
        .unwrap_err();
        assert!(matches!(
            err,
            ConfigError::Invalid {
                name: "AI_DEMO_MODE",
                ..
            }
        ));
    }

    #[test]
    fn debug_output_hides_secrets() {
        let config = config_from(&[
            ("DATABASE_URL", "postgres://user:secret@localhost/hublot"),
            ("LINKEDIN_CLIENT_ID", "client"),
            ("LINKEDIN_CLIENT_SECRET", "LinkedInSecretValue"),
        ])
        .unwrap();
        let printed = format!("{config:?}");
        assert!(!printed.contains("LinkedInSecretValue"));
        assert!(!printed.contains("secret@"));
    }
}
