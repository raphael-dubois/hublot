//! État partagé par tous les handlers (pool de connexions, configuration,
//! service IA, client LinkedIn…).
//!
//! `AppState` est cloné à chaque requête : il ne contient que des `Arc` ou des
//! types déjà partagés en interne (comme `PgPool`), donc le clone est gratuit.

use std::sync::Arc;

use axum::extract::FromRef;
use axum_extra::extract::cookie::Key;
use hublot_core::agents::directory::{ClientDirectory, PublishedClients};
use hublot_core::agents::tries::Tries;
use hublot_core::ai::AiProvider;
use hublot_core::ai::gemini::{GeminiModels, GeminiProvider};
use hublot_core::ai::http::build_client;
use hublot_core::ai::service::{AiService, KeyedProviderFactory};
use hublot_core::crypto::SecretBox;
use hublot_core::job_search::OfferSource;
use hublot_core::job_search::alternance::{LaBonneAlternance, WithApprenticeships};
use hublot_core::job_search::demo::DemoOffers;
use hublot_core::job_search::freehire::Freehire;
use hublot_core::mail::Mailer;
use hublot_core::mail::smtp::SmtpMailer;
use hublot_core::push::Pusher;
use hublot_core::push::service::{BrowserPush, DemoPush, PushService};
use sha2::{Digest, Sha512};
use sqlx::PgPool;

use crate::config::Config;
use crate::gate::{
    AGENT_IDENTITY_PLACES, AGENT_PLACES, ALERT_PLACES, CV_PLACES, EXPORT_PLACES, Gate,
    JOB_SEARCH_PLACES, MAX_WAIT, PASSWORD_PLACES,
};
use crate::linkedin::{LinkedInClient, OidcClient};

/// État de l'application injecté dans les handlers via `State<AppState>`.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub ai: Arc<AiService>,
    /// Client HTTPS partagé pour les appels sortants.
    pub http: reqwest::Client,
    /// Client LinkedIn ; `None` quand LinkedIn n'est pas configuré.
    pub linkedin: Option<Arc<dyn OidcClient>>,
    /// Service qui connaît les offres d'emploi.
    pub job_offers: Arc<dyn OfferSource>,
    /// Serveur de courrier ; `None` sans `SMTP_HOST`.
    pub mailer: Option<Arc<dyn Mailer>>,
    /// De quoi envoyer une notification à un téléphone.
    pub pusher: Arc<Pusher>,
    /// Lit la fiche qu'un agent publie sur son site.
    pub agent_directory: Arc<dyn ClientDirectory>,
    /// Chiffre et vérifie avec la clé du serveur (`ENCRYPTION_KEY`).
    pub secrets: SecretBox,
    /// Clé de signature du cookie temporaire `state`/`nonce` de LinkedIn.
    pub cookie_key: Key,
    /// Calculs Argon2 en cours (inscription, connexion, changement de mot de passe).
    pub password_gate: Gate,
    /// Exports de compte en préparation.
    pub export_gate: Gate,
    /// CV en cours de lecture par Gemini.
    pub cv_gate: Gate,
    /// Recherches d'offres en cours.
    pub job_search_gate: Gate,
    /// Codes et premières notifications en cours d'envoi.
    pub alert_gate: Gate,
    /// Outils d'agents en cours.
    pub agent_gate: Gate,
    /// Fiches d'agents en cours de lecture.
    pub agent_identity_gate: Gate,
    /// Recherches que les agents de chaque compte viennent d'essayer.
    pub agent_tries: Arc<Tries>,
}

impl AppState {
    /// Construit l'état à partir d'un pool déjà migré et de la configuration :
    /// Gemini avec la clé de chaque personne (Hublot n'a pas de clé à lui).
    pub fn new(pool: PgPool, config: Config) -> Self {
        let http = build_client();
        // Une seule mémoire des modèles saturés, partagée par toutes les clés
        // personnelles (chacune a ses propres entrées).
        let models = GeminiModels::new(
            config.gemini_text_model.clone(),
            config.gemini_tts_model.clone(),
        );
        let own_key_factory: KeyedProviderFactory = {
            let http = http.clone();
            Arc::new(move |key: String| {
                Arc::new(GeminiProvider::new(http.clone(), key, models.clone()))
                    as Arc<dyn AiProvider>
            })
        };
        let ai = AiService::new(
            config.ai_mock_mode(),
            own_key_factory,
            SecretBox::new(&config.encryption_key),
        );
        Self::with_ai(pool, config, ai, http)
    }

    /// Construit l'état avec un service IA fourni (tests : fournisseurs simulés).
    pub fn with_ai(pool: PgPool, config: Config, ai: AiService, http: reqwest::Client) -> Self {
        let linkedin = config.linkedin.clone().map(|linkedin| {
            Arc::new(LinkedInClient::new(http.clone(), linkedin)) as Arc<dyn OidcClient>
        });
        let job_offers: Arc<dyn OfferSource> = match config.la_bonne_alternance_key.clone() {
            _ if config.job_search_demo => Arc::new(DemoOffers),
            Some(key) => Arc::new(WithApprenticeships {
                usual: Freehire::new(),
                apprenticeships: LaBonneAlternance::new(key),
            }),
            None => Arc::new(Freehire::new()),
        };
        let mailer = config
            .smtp
            .as_ref()
            .map(|smtp| Arc::new(SmtpMailer::new(smtp)) as Arc<dyn Mailer>);
        let push_service: Arc<dyn PushService> = if config.push_demo {
            Arc::new(DemoPush)
        } else {
            Arc::new(BrowserPush::new())
        };
        let secrets = SecretBox::new(&config.encryption_key);
        let pusher = Pusher::new(push_service, secrets.clone(), &config.frontend_url);
        let cookie_key = derive_cookie_key(&config.encryption_key);
        Self {
            pool,
            config: Arc::new(config),
            ai: Arc::new(ai),
            http,
            linkedin,
            job_offers,
            mailer,
            pusher: Arc::new(pusher),
            agent_directory: Arc::new(PublishedClients::new()),
            secrets,
            cookie_key,
            password_gate: Gate::new(PASSWORD_PLACES, MAX_WAIT),
            export_gate: Gate::new(EXPORT_PLACES, MAX_WAIT),
            cv_gate: Gate::new(CV_PLACES, MAX_WAIT),
            job_search_gate: Gate::new(JOB_SEARCH_PLACES, MAX_WAIT),
            alert_gate: Gate::new(ALERT_PLACES, MAX_WAIT),
            agent_gate: Gate::new(AGENT_PLACES, MAX_WAIT),
            agent_identity_gate: Gate::new(AGENT_IDENTITY_PLACES, MAX_WAIT),
            agent_tries: Arc::default(),
        }
    }

    /// Remplace le client LinkedIn (tests : faux fournisseur OpenID Connect).
    pub fn with_linkedin_client(mut self, client: Arc<dyn OidcClient>) -> Self {
        self.linkedin = Some(client);
        self
    }

    /// Remplace le service d'offres (tests : réponses choisies, panne simulée).
    pub fn with_offer_source(mut self, source: Arc<dyn OfferSource>) -> Self {
        self.job_offers = source;
        self
    }

    /// Remplace le serveur de courrier (tests : messages gardés, panne simulée).
    pub fn with_mailer(mut self, mailer: Arc<dyn Mailer>) -> Self {
        self.mailer = Some(mailer);
        self
    }

    /// Remplace la lecture des fiches d'agents (tests : fiches choisies).
    pub fn with_agent_directory(mut self, directory: Arc<dyn ClientDirectory>) -> Self {
        self.agent_directory = directory;
        self
    }

    /// Remplace les services de notifications (tests : messages gardés, panne simulée).
    pub fn with_push_service(mut self, service: Arc<dyn PushService>) -> Self {
        let site = &self.config.frontend_url;
        self.pusher = Arc::new(Pusher::new(service, self.secrets.clone(), site));
        self
    }
}

/// Clé de 64 octets dérivée de `ENCRYPTION_KEY` (avec un libellé distinct,
/// pour ne jamais réutiliser la même clé à deux usages).
fn derive_cookie_key(encryption_key: &[u8; 32]) -> Key {
    let mut hasher = Sha512::new();
    hasher.update(b"hublot/oauth-state-cookie/v1");
    hasher.update(encryption_key);
    Key::from(hasher.finalize().as_slice())
}

/// Permet à `SignedCookieJar` de trouver sa clé dans l'état.
impl FromRef<AppState> for Key {
    fn from_ref(state: &AppState) -> Self {
        state.cookie_key.clone()
    }
}
