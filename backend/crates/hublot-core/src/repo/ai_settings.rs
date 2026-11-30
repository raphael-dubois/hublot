//! Tables `ai_settings` (fournisseur et clé chiffrée) et `ai_usage` (quota).

use chrono::NaiveDate;
use sqlx::PgPool;
use uuid::Uuid;

use crate::crypto::Sealed;
use crate::domain::AiProviderKind;
use crate::error::CoreResult;

/// Réglages IA stockés (la clé reste chiffrée).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct StoredAiSettings {
    pub provider: AiProviderKind,
    pub api_key_nonce: Option<Vec<u8>>,
    pub api_key_ciphertext: Option<Vec<u8>>,
    pub key_last4: Option<String>,
}

impl StoredAiSettings {
    /// Réglages par défaut d'un utilisateur qui n'a jamais rien changé.
    pub fn default_hublot() -> Self {
        Self {
            provider: AiProviderKind::Hublot,
            api_key_nonce: None,
            api_key_ciphertext: None,
            key_last4: None,
        }
    }

    /// Clé chiffrée, si l'utilisateur en a enregistré une.
    pub fn sealed_key(&self) -> Option<Sealed> {
        match (&self.api_key_nonce, &self.api_key_ciphertext) {
            (Some(nonce), Some(ciphertext)) => Some(Sealed {
                nonce: nonce.clone(),
                ciphertext: ciphertext.clone(),
            }),
            _ => None,
        }
    }
}

/// Réglages de l'utilisateur (valeurs par défaut s'il n'y a pas de ligne).
pub async fn get(pool: &PgPool, user_id: Uuid) -> CoreResult<StoredAiSettings> {
    Ok(sqlx::query_as::<_, StoredAiSettings>(
        "SELECT provider, api_key_nonce, api_key_ciphertext, key_last4 \
         FROM ai_settings WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .unwrap_or_else(StoredAiSettings::default_hublot))
}

/// Enregistre une nouvelle clé personnelle chiffrée et passe en `own_key`.
pub async fn save_key(
    pool: &PgPool,
    user_id: Uuid,
    sealed: &Sealed,
    last4: &str,
) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO ai_settings (user_id, provider, api_key_nonce, api_key_ciphertext, key_last4) \
         VALUES ($1, 'own_key', $2, $3, $4) \
         ON CONFLICT (user_id) DO UPDATE SET provider = 'own_key', \
         api_key_nonce = EXCLUDED.api_key_nonce, api_key_ciphertext = EXCLUDED.api_key_ciphertext, \
         key_last4 = EXCLUDED.key_last4, updated_at = now()",
    )
    .bind(user_id)
    .bind(&sealed.nonce)
    .bind(&sealed.ciphertext)
    .bind(last4)
    .execute(pool)
    .await?;
    Ok(())
}

/// Change de fournisseur sans toucher à la clé enregistrée.
pub async fn set_provider(
    pool: &PgPool,
    user_id: Uuid,
    provider: AiProviderKind,
) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO ai_settings (user_id, provider) VALUES ($1, $2) \
         ON CONFLICT (user_id) DO UPDATE SET provider = EXCLUDED.provider, updated_at = now()",
    )
    .bind(user_id)
    .bind(provider)
    .execute(pool)
    .await?;
    Ok(())
}

/// Supprime la clé personnelle et revient à la clé Hublot.
pub async fn clear_key(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO ai_settings (user_id, provider) VALUES ($1, 'hublot') \
         ON CONFLICT (user_id) DO UPDATE SET provider = 'hublot', api_key_nonce = NULL, \
         api_key_ciphertext = NULL, key_last4 = NULL, updated_at = now()",
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Consomme une unité de quota de façon **atomique** : renvoie `false` (et ne
/// compte rien) si la limite du jour est déjà atteinte, même en cas de
/// requêtes simultanées.
pub async fn try_consume_quota(
    pool: &PgPool,
    user_id: Uuid,
    day: NaiveDate,
    limit: i32,
) -> CoreResult<bool> {
    let consumed = sqlx::query_scalar::<_, i32>(
        "INSERT INTO ai_usage (user_id, day, count) SELECT $1, $2, 1 WHERE $3 > 0 \
         ON CONFLICT (user_id, day) DO UPDATE SET count = ai_usage.count + 1 \
         WHERE ai_usage.count < $3 RETURNING count",
    )
    .bind(user_id)
    .bind(day)
    .bind(limit)
    .fetch_optional(pool)
    .await?;
    Ok(consumed.is_some())
}

/// Rend une unité de quota (appel IA qui a échoué : l'utilisateur ne paie pas).
pub async fn refund_quota(pool: &PgPool, user_id: Uuid, day: NaiveDate) -> CoreResult<()> {
    sqlx::query(
        "UPDATE ai_usage SET count = greatest(count - 1, 0) WHERE user_id = $1 AND day = $2",
    )
    .bind(user_id)
    .bind(day)
    .execute(pool)
    .await?;
    Ok(())
}

/// Nombre d'appels déjà consommés ce jour-là.
pub async fn quota_used(pool: &PgPool, user_id: Uuid, day: NaiveDate) -> CoreResult<i32> {
    Ok(
        sqlx::query_scalar::<_, i32>("SELECT count FROM ai_usage WHERE user_id = $1 AND day = $2")
            .bind(user_id)
            .bind(day)
            .fetch_optional(pool)
            .await?
            .unwrap_or(0),
    )
}

/// Consommation quotidienne de l'IA (export RGPD).
pub async fn usage_history(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<(NaiveDate, i32)>> {
    Ok(sqlx::query_as::<_, (NaiveDate, i32)>(
        "SELECT day, count FROM ai_usage WHERE user_id = $1 ORDER BY day",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}
