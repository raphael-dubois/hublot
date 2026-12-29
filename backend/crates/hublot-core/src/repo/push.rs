//! Tables `push_devices` et `push_key` : les téléphones qui reçoivent des
//! notifications, et la clé qui les signe. Tout est filtré par `user_id`, sauf ce que
//! lit le facteur (`hublot-api/src/postman.rs`), qui sert tous les comptes.

use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::crypto::Sealed;
use crate::domain::alert_settings::{Device, MAX_DEVICES, NewDevice};
use crate::error::{CoreError, CoreResult};
use crate::messages::field;
use crate::push::Address;

/// Clé du serveur, chiffrée. `None` tant que personne n'en a eu besoin.
pub async fn sealed_key(pool: &PgPool) -> CoreResult<Option<Sealed>> {
    let row: Option<(Vec<u8>, Vec<u8>)> = sqlx::query_as("SELECT nonce, ciphertext FROM push_key")
        .fetch_optional(pool)
        .await?;
    Ok(row.map(|(nonce, ciphertext)| Sealed { nonce, ciphertext }))
}

/// Garde la clé du serveur, et rend celle qui compte : si un autre a créé la sienne
/// juste avant, c'est la première.
pub async fn keep_key(pool: &PgPool, sealed: &Sealed) -> CoreResult<Sealed> {
    let (nonce, ciphertext) = sqlx::query_as(
        "INSERT INTO push_key AS kept (nonce, ciphertext) VALUES ($1, $2) \
         ON CONFLICT (only_one) DO UPDATE SET nonce = kept.nonce \
         RETURNING nonce, ciphertext",
    )
    .bind(&sealed.nonce)
    .bind(&sealed.ciphertext)
    .fetch_one(pool)
    .await?;
    Ok(Sealed { nonce, ciphertext })
}

/// Oublie la clé du serveur, et tous les appareils : ils n'acceptaient qu'elle.
pub async fn forget_key(pool: &PgPool) -> CoreResult<()> {
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM push_devices")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM push_key")
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

/// Appareils du compte, du plus ancien au plus récent.
pub async fn list(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Device>> {
    Ok(sqlx::query_as(
        "SELECT id, label, created_at FROM push_devices WHERE user_id = $1 \
         ORDER BY created_at, id",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?)
}

/// Inscrit un appareil et rend son identifiant. S'il l'était déjà, dans ce compte ou un
/// autre, il change de nom et de compte : un téléphone ne reçoit les alertes que d'une
/// personne.
pub async fn add(
    pool: &PgPool,
    user_id: Uuid,
    new: &NewDevice,
    now: OffsetDateTime,
) -> CoreResult<Uuid> {
    let mut tx = pool.begin().await?;
    // La ligne du compte est retenue : deux inscriptions ensemble ne dépassent pas la
    // limite.
    sqlx::query("SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    let others: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM push_devices WHERE user_id = $1 AND endpoint <> $2",
    )
    .bind(user_id)
    .bind(&new.address.endpoint)
    .fetch_one(&mut *tx)
    .await?;
    if others >= MAX_DEVICES {
        return Err(CoreError::field("label", field::TOO_MANY_DEVICES));
    }
    let id = sqlx::query_scalar(
        "INSERT INTO push_devices (id, user_id, endpoint, public_key, auth, label, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, public_key = $4, auth = $5, \
             label = $6, created_at = $7, failures = 0, retry_at = NULL \
         RETURNING id",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&new.address.endpoint)
    .bind(&new.address.public_key)
    .bind(&new.address.auth)
    .bind(&new.label)
    .bind(now)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(id)
}

/// Retire un appareil.
pub async fn delete(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<()> {
    let deleted = sqlx::query("DELETE FROM push_devices WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Err(CoreError::NotFound);
    }
    Ok(())
}

/// Appareils du compte à qui envoyer une nouvelle arrivée à `created_at` : inscrits
/// avant elle, et pas mis en pause après un échec.
pub async fn list_ready(
    pool: &PgPool,
    user_id: Uuid,
    created_at: OffsetDateTime,
    now: OffsetDateTime,
) -> CoreResult<Vec<ReadyDevice>> {
    Ok(sqlx::query_as(
        "SELECT id, endpoint, public_key, auth FROM push_devices \
         WHERE user_id = $1 AND created_at < $2 AND (retry_at IS NULL OR retry_at <= $3) \
         ORDER BY created_at, id",
    )
    .bind(user_id)
    .bind(created_at)
    .bind(now)
    .fetch_all(pool)
    .await?)
}

/// Appareil prêt à recevoir, avec son adresse.
#[derive(sqlx::FromRow)]
pub struct ReadyDevice {
    pub id: Uuid,
    #[sqlx(flatten)]
    pub address: Address,
}

/// Oublie un appareil qui n'existe plus.
pub async fn forget(pool: &PgPool, id: Uuid) -> CoreResult<()> {
    sqlx::query("DELETE FROM push_devices WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

/// L'appareil a reçu : ses échecs passés ne comptent plus.
pub async fn note_success(pool: &PgPool, id: Uuid) -> CoreResult<()> {
    sqlx::query(
        "UPDATE push_devices SET failures = 0, retry_at = NULL WHERE id = $1 AND failures > 0",
    )
    .bind(id)
    .execute(pool)
    .await?;
    Ok(())
}

/// L'envoi a raté : l'appareil est laissé tranquille deux minutes, puis quatre, huit,
/// jusqu'à une heure.
pub async fn note_failure(pool: &PgPool, id: Uuid, now: OffsetDateTime) -> CoreResult<()> {
    sqlx::query(
        "UPDATE push_devices SET failures = least(failures + 1, 6), \
             retry_at = $2 + least(2 ^ (failures + 1), 60) * interval '1 minute' \
         WHERE id = $1",
    )
    .bind(id)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}
