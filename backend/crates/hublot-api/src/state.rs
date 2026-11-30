//! État partagé par tous les handlers (pool de connexions, configuration,
//! service IA…).
//!
//! `AppState` est cloné à chaque requête : il ne contient que des `Arc` ou des
//! types déjà partagés en interne (comme `PgPool`), donc le clone est gratuit.

use std::sync::Arc;

use hublot_core::ai::AiProvider;
use hublot_core::ai::gemini::{GeminiModels, GeminiProvider};
use hublot_core::ai::http::build_client;
use hublot_core::ai::service::{AiService, KeyedProviderFactory};
use hublot_core::crypto::SecretBox;
use sqlx::PgPool;

use crate::config::Config;

/// État de l'application injecté dans les handlers via `State<AppState>`.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub ai: Arc<AiService>,
    /// Client HTTPS partagé pour les appels sortants.
    pub http: reqwest::Client,
}

impl AppState {
    /// Construit l'état à partir d'un pool déjà migré et de la configuration :
    /// Gemini si `GEMINI_API_KEY` est renseignée, sinon mode démo.
    pub fn new(pool: PgPool, config: Config) -> Self {
        let http = build_client();
        let models = GeminiModels {
            text: config.gemini_text_model.clone(),
            tts: config.gemini_tts_model.clone(),
        };
        let hublot: Option<Arc<dyn AiProvider>> = config.gemini_api_key.clone().map(|key| {
            Arc::new(GeminiProvider::new(http.clone(), key, models.clone())) as Arc<dyn AiProvider>
        });
        let own_key_factory: KeyedProviderFactory = {
            let http = http.clone();
            Arc::new(move |key: String| {
                Arc::new(GeminiProvider::new(http.clone(), key, models.clone()))
                    as Arc<dyn AiProvider>
            })
        };
        let ai = AiService::new(
            hublot,
            own_key_factory,
            SecretBox::new(&config.encryption_key),
            config.ai_daily_quota,
        );
        Self::with_ai(pool, config, ai, http)
    }

    /// Construit l'état avec un service IA fourni (tests : fournisseurs simulés).
    pub fn with_ai(pool: PgPool, config: Config, ai: AiService, http: reqwest::Client) -> Self {
        Self {
            pool,
            config: Arc::new(config),
            ai: Arc::new(ai),
            http,
        }
    }
}
