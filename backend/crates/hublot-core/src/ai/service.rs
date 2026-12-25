//! Choix du fournisseur d'IA.
//!
//! Hublot n'héberge pas d'IA : chaque personne utilise sa propre clé Gemini,
//! créée gratuitement dans Google AI Studio. Il n'y a donc ni clé serveur ni
//! quota.
//!
//! | Réglage de l'utilisateur | Fournisseur utilisé |
//! |---|---|
//! | `own_key` avec clé enregistrée | Gemini, clé de l'utilisateur (déchiffrée) |
//! | `own_key` sans clé, mode démo (`AI_DEMO_MODE`, hors production) | `MockProvider` |
//! | `own_key` sans clé | `409 AI_NOT_CONFIGURED` |
//! | `local` | `400 LOCAL_AI_DESKTOP_ONLY` (réservé au desktop) |
//!
//! Chaque action IA suit le même schéma :
//! `acquire` (choix du fournisseur) → appel au fournisseur → `settle`
//! (convertit l'erreur).

use std::sync::Arc;

use sqlx::PgPool;
use uuid::Uuid;

use crate::ai::{AiError, AiProvider, mock::MockProvider};
use crate::crypto::SecretBox;
use crate::domain::AiProviderKind;
use crate::domain::ai::{self, AiSettings, AiSettingsInput, AiSettingsPatch};
use crate::error::{CoreError, CoreResult, Validator};
use crate::messages::field as msg;
use crate::repo::ai_settings as repo;

/// Fabrique un fournisseur à partir d'une clé personnelle.
pub type KeyedProviderFactory = Arc<dyn Fn(String) -> Arc<dyn AiProvider> + Send + Sync>;

/// Longueur acceptée pour une clé API saisie (garde-fou avant l'appel à Google).
const API_KEY_LENGTH: std::ops::RangeInclusive<usize> = 20..=256;

/// Service IA partagé par toutes les requêtes.
pub struct AiService {
    /// Réponses simulées pour qui n'a pas de clé (développement et tests).
    demo_mode: bool,
    mock: Arc<dyn AiProvider>,
    own_key_factory: KeyedProviderFactory,
    secret_box: SecretBox,
}

/// Fournisseur prêt pour une action.
pub struct AiHandle {
    pub provider: Arc<dyn AiProvider>,
}

impl AiService {
    /// Crée le service. `demo_mode` n'est jamais vrai en production.
    pub fn new(
        demo_mode: bool,
        own_key_factory: KeyedProviderFactory,
        secret_box: SecretBox,
    ) -> Self {
        Self {
            demo_mode,
            mock: Arc::new(MockProvider),
            own_key_factory,
            secret_box,
        }
    }

    /// Vrai quand les personnes sans clé reçoivent des réponses simulées.
    pub fn demo_mode(&self) -> bool {
        self.demo_mode
    }

    /// Réglages IA de l'utilisateur, au format du contrat.
    pub async fn settings(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiSettings> {
        let stored = repo::get(pool, user_id).await?;
        let has_own_key = stored.sealed_key().is_some();
        Ok(AiSettings {
            provider: stored.provider,
            has_own_key,
            key_last4: stored.key_last4.clone(),
            local_available: false,
            mock_mode: self.demo_mode && !has_own_key,
            auto_analysis: stored.auto_analysis,
        })
    }

    /// `PATCH /api/ai/settings` : coupe ou rétablit l'IA automatique.
    pub async fn patch_settings(
        &self,
        pool: &PgPool,
        user_id: Uuid,
        patch: AiSettingsPatch,
    ) -> CoreResult<AiSettings> {
        if let Some(enabled) = patch.auto_analysis {
            repo::set_auto_analysis(pool, user_id, enabled).await?;
        }
        self.settings(pool, user_id).await
    }

    /// `PUT /api/ai/settings` : change de fournisseur et, si fournie, teste puis
    /// enregistre (chiffrée) une nouvelle clé personnelle.
    pub async fn update_settings(
        &self,
        pool: &PgPool,
        user_id: Uuid,
        input: AiSettingsInput,
    ) -> CoreResult<AiSettings> {
        let Some(provider) = input.provider else {
            return Err(CoreError::field("provider", msg::REQUIRED));
        };
        match provider {
            AiProviderKind::Local => return Err(CoreError::LocalAiDesktopOnly),
            AiProviderKind::OwnKey => {
                let api_key = input
                    .api_key
                    .map(|key| key.trim().to_owned())
                    .filter(|key| !key.is_empty());
                match api_key {
                    Some(api_key) => {
                        let mut v = Validator::new();
                        v.check(
                            API_KEY_LENGTH.contains(&api_key.chars().count())
                                && !api_key.chars().any(char::is_whitespace),
                            "api_key",
                            msg::INVALID_VALUE,
                        );
                        v.finish()?;
                        // La clé est testée auprès de Google AVANT d'être enregistrée.
                        (self.own_key_factory)(api_key.clone())
                            .validate_key()
                            .await
                            .map_err(CoreError::from)?;
                        let sealed = self
                            .secret_box
                            .seal(api_key.as_bytes(), user_id.as_bytes())?;
                        repo::save_key(pool, user_id, &sealed, &ai::last4(&api_key)).await?;
                        tracing::info!(%user_id, "personal gemini key validated and stored");
                    }
                    None => {
                        let stored = repo::get(pool, user_id).await?;
                        if stored.sealed_key().is_none() {
                            return Err(CoreError::field("api_key", msg::API_KEY_REQUIRED));
                        }
                        repo::set_provider(pool, user_id, provider).await?;
                    }
                }
            }
        }
        self.settings(pool, user_id).await
    }

    /// `DELETE /api/ai/settings/key` : oublie la clé. L'IA reste indisponible
    /// jusqu'à l'ajout d'une nouvelle clé.
    pub async fn delete_key(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiSettings> {
        repo::clear_key(pool, user_id).await?;
        self.settings(pool, user_id).await
    }

    /// Choisit le fournisseur de l'utilisateur : sa clé Gemini, les réponses
    /// simulées en mode démo, sinon `409 AI_NOT_CONFIGURED`.
    pub async fn acquire(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiHandle> {
        let stored = repo::get(pool, user_id).await?;
        match stored.provider {
            AiProviderKind::Local => Err(CoreError::LocalAiDesktopOnly),
            AiProviderKind::OwnKey => match stored.sealed_key() {
                Some(sealed) => {
                    let key = self.secret_box.open(&sealed, user_id.as_bytes())?;
                    let key = String::from_utf8(key).map_err(|_| {
                        CoreError::Internal("stored api key is not utf-8".to_owned())
                    })?;
                    Ok(AiHandle {
                        provider: (self.own_key_factory)(key),
                    })
                }
                None if self.demo_mode => Ok(AiHandle {
                    provider: self.mock.clone(),
                }),
                None => Err(CoreError::AiNotConfigured),
            },
        }
    }
}

impl AiHandle {
    /// Termine l'action : convertit l'erreur du fournisseur en erreur de l'API.
    pub fn settle<T>(&self, result: Result<T, AiError>) -> CoreResult<T> {
        result.map_err(CoreError::from)
    }
}
