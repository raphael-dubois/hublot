//! Choix du fournisseur d'IA et quota quotidien.
//!
//! | Réglage de l'utilisateur | Fournisseur utilisé | Quota |
//! |---|---|---|
//! | `hublot`, serveur avec `GEMINI_API_KEY` | Gemini, clé de Hublot | oui (`AI_DAILY_QUOTA`) |
//! | `hublot`, serveur sans clé (mode démo) | `MockProvider` | non |
//! | `own_key` avec clé enregistrée | Gemini, clé de l'utilisateur (déchiffrée) | non |
//! | `own_key` sans clé | – | `503 AI_NOT_CONFIGURED` |
//! | `local` | – | `400 LOCAL_AI_DESKTOP_ONLY` (réservé au desktop) |
//!
//! Chaque action IA suit le même schéma :
//! `acquire` (choix + quota) → appel au fournisseur → `settle` (rembourse le
//! quota si l'appel a échoué, convertit l'erreur).

use std::sync::Arc;

use chrono::{NaiveDate, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::ai::{AiError, AiProvider, mock::MockProvider};
use crate::crypto::SecretBox;
use crate::domain::AiProviderKind;
use crate::domain::ai::{self, AiQuota, AiSettings, AiSettingsInput};
use crate::error::{CoreError, CoreResult, Validator};
use crate::messages::field as msg;
use crate::repo::ai_settings as repo;

/// Fabrique un fournisseur à partir d'une clé personnelle.
pub type KeyedProviderFactory = Arc<dyn Fn(String) -> Arc<dyn AiProvider> + Send + Sync>;

/// Longueur acceptée pour une clé API saisie (garde-fou avant l'appel à Google).
const API_KEY_LENGTH: std::ops::RangeInclusive<usize> = 20..=256;

/// Service IA partagé par toutes les requêtes.
pub struct AiService {
    /// Fournisseur de la clé Hublot ; `None` = mode démo.
    hublot: Option<Arc<dyn AiProvider>>,
    mock: Arc<dyn AiProvider>,
    own_key_factory: KeyedProviderFactory,
    secret_box: SecretBox,
    daily_quota: i32,
}

/// Fournisseur prêt pour une action, avec l'éventuelle unité de quota prise.
pub struct AiHandle {
    pub provider: Arc<dyn AiProvider>,
    charge: Option<(Uuid, NaiveDate)>,
    uses_own_key: bool,
}

impl AiService {
    /// Crée le service. `hublot` vaut `None` en mode démo.
    pub fn new(
        hublot: Option<Arc<dyn AiProvider>>,
        own_key_factory: KeyedProviderFactory,
        secret_box: SecretBox,
        daily_quota: i32,
    ) -> Self {
        Self {
            hublot,
            mock: Arc::new(MockProvider),
            own_key_factory,
            secret_box,
            daily_quota,
        }
    }

    /// Vrai quand le serveur n'a pas de clé Gemini (mode démo).
    pub fn mock_mode(&self) -> bool {
        self.hublot.is_none()
    }

    /// Quota quotidien par utilisateur avec la clé Hublot.
    pub fn daily_quota(&self) -> i32 {
        self.daily_quota
    }

    /// Réglages IA de l'utilisateur, au format du contrat.
    pub async fn settings(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiSettings> {
        let stored = repo::get(pool, user_id).await?;
        let quota = if stored.provider == AiProviderKind::OwnKey {
            None
        } else {
            let now = Utc::now();
            Some(AiQuota {
                used: repo::quota_used(pool, user_id, ai::quota_day(now)).await?,
                limit: self.daily_quota,
                resets_at: ai::quota_resets_at(now),
            })
        };
        Ok(AiSettings {
            provider: stored.provider,
            has_own_key: stored.sealed_key().is_some(),
            key_last4: stored.key_last4.clone(),
            local_available: false,
            mock_mode: stored.provider == AiProviderKind::Hublot && self.mock_mode(),
            quota,
        })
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
            AiProviderKind::Hublot => repo::set_provider(pool, user_id, provider).await?,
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

    /// `DELETE /api/ai/settings/key` : oublie la clé, revient à la clé Hublot.
    pub async fn delete_key(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiSettings> {
        repo::clear_key(pool, user_id).await?;
        self.settings(pool, user_id).await
    }

    /// Choisit le fournisseur de l'utilisateur et consomme une unité de quota
    /// si nécessaire (`429 AI_QUOTA_EXCEEDED` au-delà de la limite).
    pub async fn acquire(&self, pool: &PgPool, user_id: Uuid) -> CoreResult<AiHandle> {
        let stored = repo::get(pool, user_id).await?;
        match stored.provider {
            AiProviderKind::Local => Err(CoreError::LocalAiDesktopOnly),
            AiProviderKind::OwnKey => {
                let sealed = stored.sealed_key().ok_or(CoreError::AiNotConfigured)?;
                let key = self.secret_box.open(&sealed, user_id.as_bytes())?;
                let key = String::from_utf8(key)
                    .map_err(|_| CoreError::Internal("stored api key is not utf-8".to_owned()))?;
                Ok(AiHandle {
                    provider: (self.own_key_factory)(key),
                    charge: None,
                    uses_own_key: true,
                })
            }
            AiProviderKind::Hublot => match &self.hublot {
                None => Ok(AiHandle {
                    provider: self.mock.clone(),
                    charge: None,
                    uses_own_key: false,
                }),
                Some(provider) => {
                    let day = ai::quota_day(Utc::now());
                    if !repo::try_consume_quota(pool, user_id, day, self.daily_quota).await? {
                        return Err(CoreError::AiQuotaExceeded);
                    }
                    Ok(AiHandle {
                        provider: provider.clone(),
                        charge: Some((user_id, day)),
                        uses_own_key: false,
                    })
                }
            },
        }
    }
}

impl AiHandle {
    /// Termine l'action : en cas d'échec, l'unité de quota est rendue et
    /// l'erreur convertie. Une clé Hublot refusée est un problème serveur,
    /// pas une erreur de l'utilisateur : elle devient `AI_PROVIDER_ERROR`.
    pub async fn settle<T>(&self, pool: &PgPool, result: Result<T, AiError>) -> CoreResult<T> {
        match result {
            Ok(value) => Ok(value),
            Err(err) => {
                self.refund(pool).await;
                Err(match err {
                    AiError::KeyInvalid if !self.uses_own_key => {
                        CoreError::AiProvider("the server gemini key was rejected".to_owned())
                    }
                    other => other.into(),
                })
            }
        }
    }

    /// Rend l'unité de quota prise par [`AiService::acquire`] (si elle existe).
    pub async fn refund(&self, pool: &PgPool) {
        if let Some((user_id, day)) = self.charge
            && let Err(err) = repo::refund_quota(pool, user_id, day).await
        {
            tracing::warn!(error = %err, "could not refund ai quota");
        }
    }
}
