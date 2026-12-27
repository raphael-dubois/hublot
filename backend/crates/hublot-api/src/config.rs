//! Configuration de l'API, lue depuis les variables d'environnement.
//!
//! Toutes les variables sont documentées dans `backend/.env.example`.
//! Les noms des modèles Gemini ne sont écrits **qu'ici** (valeurs par défaut)
//! et dans `.env.example` : ils changent souvent, on ne les code pas ailleurs.

use std::fmt;
use std::net::{IpAddr, Ipv4Addr};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use hublot_core::domain::validate::is_valid_email;
use hublot_core::mail::smtp::{Mailbox, SmtpSettings, TLS_PORT};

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

/// Comptes qui peuvent chercher des offres d'emploi (`JOB_SEARCH_ACCESS`).
///
/// Le service d'offres n'est gratuit que pour sa propre recherche : par défaut,
/// seule la personne qui a installé Hublot s'en sert.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JobSearchAudience {
    /// Le premier compte créé sur ce serveur.
    Owner,
    /// Les comptes qui ont une de ces adresses e-mail, en minuscules.
    Emails(Vec<String>),
    /// Tous les comptes : un forfait ou un accord écrit du service est nécessaire.
    Everyone,
    /// Personne : le serveur ne contacte jamais le service.
    Nobody,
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
    pub job_search_audience: JobSearchAudience,
    /// Offres d'emploi inventées (`JOB_SEARCH_DEMO`). Développement et tests
    /// uniquement : ils ne contactent jamais le vrai service.
    pub job_search_demo: bool,
    /// Clé de La bonne alternance (`LA_BONNE_ALTERNANCE_KEY`), le service public de
    /// l'alternance. Facultative : sans elle, freehire cherche seul.
    pub la_bonne_alternance_key: Option<String>,
    /// Compte chez un hébergeur de courrier ; `None` : Hublot n'envoie pas d'e-mails.
    pub smtp: Option<SmtpSettings>,
    /// Notifications acceptées sans rien envoyer (`PUSH_DEMO`). Développement et tests
    /// uniquement.
    pub push_demo: bool,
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

        let job_search_demo = parse_or(
            "JOB_SEARCH_DEMO",
            get("JOB_SEARCH_DEMO"),
            app_env == AppEnv::Development,
        )?;
        if job_search_demo && app_env == AppEnv::Production {
            return Err(ConfigError::Invalid {
                name: "JOB_SEARCH_DEMO",
                reason: "simulated job offers are not allowed in production".to_owned(),
            });
        }

        let la_bonne_alternance_key = get("LA_BONNE_ALTERNANCE_KEY");
        if let Some(key) = &la_bonne_alternance_key
            && !key.bytes().all(|c| c.is_ascii_graphic())
        {
            return Err(ConfigError::Invalid {
                name: "LA_BONNE_ALTERNANCE_KEY",
                reason: "expected the key alone, without `Bearer` nor space".to_owned(),
            });
        }

        let push_demo = parse_or(
            "PUSH_DEMO",
            get("PUSH_DEMO"),
            app_env == AppEnv::Development,
        )?;
        if push_demo && app_env == AppEnv::Production {
            return Err(ConfigError::Invalid {
                name: "PUSH_DEMO",
                reason: "simulated notifications are not allowed in production".to_owned(),
            });
        }

        let smtp = match get("SMTP_HOST") {
            None => None,
            Some(host) => {
                // Une adresse web ou un port collé échoueraient à chaque envoi, sans bruit.
                if host.contains(['/', ':', '@']) || host.contains(char::is_whitespace) {
                    return Err(ConfigError::Invalid {
                        name: "SMTP_HOST",
                        reason: "expected a host name only (the port goes in SMTP_PORT)".to_owned(),
                    });
                }
                let username = get("SMTP_USERNAME").ok_or(ConfigError::Missing("SMTP_USERNAME"))?;
                let password = get("SMTP_PASSWORD").ok_or(ConfigError::Missing("SMTP_PASSWORD"))?;
                Some(SmtpSettings {
                    host,
                    port: parse_or("SMTP_PORT", get("SMTP_PORT"), TLS_PORT)?,
                    from: sender(get("MAIL_FROM").as_deref().unwrap_or(&username))?,
                    username,
                    password,
                })
            }
        };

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
            job_search_audience: job_search_audience(get("JOB_SEARCH_ACCESS"))?,
            job_search_demo,
            la_bonne_alternance_key,
            smtp,
            push_demo,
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

    /// Vrai si La bonne alternance est interrogée, en plus, pour une alternance.
    pub fn la_bonne_alternance(&self) -> bool {
        self.la_bonne_alternance_key.is_some()
    }
}

/// Lit `JOB_SEARCH_ACCESS` : `owner`, `everyone`, `off`, ou des adresses e-mail
/// séparées par des virgules.
fn job_search_audience(value: Option<String>) -> Result<JobSearchAudience, ConfigError> {
    let value = value.unwrap_or_default().to_lowercase();
    Ok(match value.as_str() {
        "" | "owner" => JobSearchAudience::Owner,
        "everyone" => JobSearchAudience::Everyone,
        "off" => JobSearchAudience::Nobody,
        list => {
            let emails: Vec<String> = list
                .split(',')
                .map(str::trim)
                .filter(|email| !email.is_empty())
                .map(str::to_owned)
                .collect();
            if emails.is_empty() || !emails.iter().all(|email| is_valid_email(email)) {
                return Err(ConfigError::Invalid {
                    name: "JOB_SEARCH_ACCESS",
                    reason: "expected owner, everyone, off or e-mail addresses".to_owned(),
                });
            }
            JobSearchAudience::Emails(emails)
        }
    })
}

/// Lit l'adresse d'où partent les e-mails : `alertes@example.com`, ou
/// `Nom <alertes@example.com>`. Sans nom, c'est « Hublot » qui écrit.
fn sender(value: &str) -> Result<Mailbox, ConfigError> {
    let mut sender: Mailbox = value.parse().map_err(|_| ConfigError::Invalid {
        name: "MAIL_FROM",
        reason: "expected an e-mail address (by default, SMTP_USERNAME)".to_owned(),
    })?;
    sender.name.get_or_insert_with(|| "Hublot".to_owned());
    Ok(sender)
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

/// N'affiche jamais les secrets (clé de chiffrement, secret LinkedIn, clé de La bonne
/// alternance, compte de courrier, mot de passe contenu dans `DATABASE_URL`).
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
            .field("job_search_demo", &self.job_search_demo)
            .field("la_bonne_alternance", &self.la_bonne_alternance())
            .field("smtp_enabled", &self.smtp.is_some())
            .field("push_demo", &self.push_demo)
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
    fn the_job_search_is_for_the_owner_unless_told_otherwise() {
        let audience = |value: &str| {
            config_from(&[
                ("DATABASE_URL", "postgres://localhost/hublot"),
                ("JOB_SEARCH_ACCESS", value),
            ])
            .map(|config| config.job_search_audience)
        };
        assert_eq!(audience("").unwrap(), JobSearchAudience::Owner);
        assert_eq!(audience("owner").unwrap(), JobSearchAudience::Owner);
        assert_eq!(audience("Everyone").unwrap(), JobSearchAudience::Everyone);
        assert_eq!(audience("off").unwrap(), JobSearchAudience::Nobody);
        assert_eq!(
            audience("Alex@Example.com, sam@example.com,").unwrap(),
            JobSearchAudience::Emails(vec![
                "alex@example.com".to_owned(),
                "sam@example.com".to_owned()
            ])
        );
        // Une faute de frappe n'ouvre ni ne ferme rien en silence.
        for wrong in ["all", "alex", ","] {
            assert!(
                matches!(
                    audience(wrong),
                    Err(ConfigError::Invalid {
                        name: "JOB_SEARCH_ACCESS",
                        ..
                    })
                ),
                "{wrong}"
            );
        }
    }

    #[test]
    fn production_refuses_simulated_job_offers() {
        let production = |demo: &str| {
            config_from(&[
                ("APP_ENV", "production"),
                ("DATABASE_URL", "postgres://localhost/hublot"),
                (
                    "ENCRYPTION_KEY",
                    "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
                ),
                ("JOB_SEARCH_DEMO", demo),
            ])
        };
        assert!(!production("").unwrap().job_search_demo);
        assert!(matches!(
            production("true"),
            Err(ConfigError::Invalid {
                name: "JOB_SEARCH_DEMO",
                ..
            })
        ));
        let dev = config_from(&[("DATABASE_URL", "postgres://localhost/hublot")]).unwrap();
        assert!(dev.job_search_demo);
    }

    /// Le serveur de courrier est facultatif, mais jamais à moitié réglé.
    #[test]
    fn a_mail_server_needs_its_login() {
        let smtp = |pairs: &[(&str, &str)]| {
            let database = [("DATABASE_URL", "postgres://localhost/hublot")];
            config_from(&[&database[..], pairs].concat()).map(|config| config.smtp)
        };
        let host = ("SMTP_HOST", "smtp.example.com");
        let username = ("SMTP_USERNAME", "alertes@example.com");
        let password = ("SMTP_PASSWORD", "MailSecretValue");
        assert!(smtp(&[]).unwrap().is_none());
        assert!(smtp(&[("SMTP_HOST", ""), username]).unwrap().is_none());
        assert!(matches!(
            smtp(&[host, password]),
            Err(ConfigError::Missing("SMTP_USERNAME"))
        ));
        assert!(matches!(
            smtp(&[host, username]),
            Err(ConfigError::Missing("SMTP_PASSWORD"))
        ));

        let account = smtp(&[host, username, password]).unwrap().unwrap();
        assert_eq!(account.port, 465);
        assert_eq!(account.from.to_string(), "Hublot <alertes@example.com>");
        let from = ("MAIL_FROM", "Mes offres <offres@example.com>");
        let account = smtp(&[host, username, password, ("SMTP_PORT", "587"), from])
            .unwrap()
            .unwrap();
        assert_eq!(account.port, 587);
        assert_eq!(account.from.to_string(), "Mes offres <offres@example.com>");
        for wrong in ["https://smtp.example.com", "smtp.example.com:465"] {
            assert!(matches!(
                smtp(&[("SMTP_HOST", wrong), username, password]),
                Err(ConfigError::Invalid {
                    name: "SMTP_HOST",
                    ..
                })
            ));
        }
        // Un identifiant qui n'est pas une adresse demande un `MAIL_FROM`.
        assert!(matches!(
            smtp(&[host, ("SMTP_USERNAME", "login"), password]),
            Err(ConfigError::Invalid {
                name: "MAIL_FROM",
                ..
            })
        ));
    }

    #[test]
    fn debug_output_hides_secrets() {
        let config = config_from(&[
            ("DATABASE_URL", "postgres://user:secret@localhost/hublot"),
            ("LINKEDIN_CLIENT_ID", "client"),
            ("LINKEDIN_CLIENT_SECRET", "LinkedInSecretValue"),
            ("LA_BONNE_ALTERNANCE_KEY", "ApprenticeshipSecretValue"),
            ("SMTP_HOST", "smtp.example.com"),
            ("SMTP_USERNAME", "alertes@example.com"),
            ("SMTP_PASSWORD", "MailSecretValue"),
        ])
        .unwrap();
        let printed = format!("{config:?}");
        assert!(!printed.contains("SecretValue"));
        assert!(!printed.contains("secret@"));
        assert!(!printed.contains("alertes@example.com"));
        assert!(printed.contains("la_bonne_alternance: true"));
        assert!(printed.contains("smtp_enabled: true"));
    }

    #[test]
    fn the_apprenticeship_key_is_optional() {
        let read = |key: &str| {
            config_from(&[
                ("DATABASE_URL", "postgres://localhost/hublot"),
                ("LA_BONNE_ALTERNANCE_KEY", key),
            ])
        };
        assert!(!read("").unwrap().la_bonne_alternance());
        assert!(read(" a-key ").unwrap().la_bonne_alternance());
        let err = read("Bearer a-key").unwrap_err();
        assert!(!err.to_string().contains("a-key"), "{err}");
    }
}
