//! Table `ai_settings` : fournisseur et clé Gemini chiffrée.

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
    pub auto_analysis: bool,
}

impl StoredAiSettings {
    /// Réglages par défaut d'un utilisateur qui n'a jamais ajouté de clé.
    pub fn without_key() -> Self {
        Self {
            provider: AiProviderKind::OwnKey,
            api_key_nonce: None,
            api_key_ciphertext: None,
            key_last4: None,
            auto_analysis: true,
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
        "SELECT provider, api_key_nonce, api_key_ciphertext, key_last4, auto_analysis \
         FROM ai_settings WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .unwrap_or_else(StoredAiSettings::without_key))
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

/// Autorise ou non l'interface à lancer l'IA sans clic.
pub async fn set_auto_analysis(pool: &PgPool, user_id: Uuid, enabled: bool) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO ai_settings (user_id, auto_analysis) VALUES ($1, $2) \
         ON CONFLICT (user_id) DO UPDATE SET auto_analysis = EXCLUDED.auto_analysis, \
         updated_at = now()",
    )
    .bind(user_id)
    .bind(enabled)
    .execute(pool)
    .await?;
    Ok(())
}

/// Supprime la clé personnelle (l'IA reste indisponible sans nouvelle clé).
pub async fn clear_key(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    sqlx::query(
        "INSERT INTO ai_settings (user_id, provider) VALUES ($1, 'own_key') \
         ON CONFLICT (user_id) DO UPDATE SET provider = 'own_key', api_key_nonce = NULL, \
         api_key_ciphertext = NULL, key_last4 = NULL, updated_at = now()",
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}
