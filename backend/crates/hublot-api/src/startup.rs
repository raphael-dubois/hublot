//! Étapes de démarrage : connexion à PostgreSQL, migrations automatiques et
//! catalogue des certifications.

use std::time::Duration;

use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

/// Erreur fatale au démarrage, affichée dans les logs avant de quitter.
#[derive(Debug, thiserror::Error)]
pub enum StartupError {
    #[error("cannot connect to the database: {0}")]
    Database(#[from] sqlx::Error),
    #[error("cannot apply migrations: {0}")]
    Migration(#[from] sqlx::migrate::MigrateError),
}

/// Nombre de tentatives de connexion avant d'abandonner.
const CONNECT_ATTEMPTS: u32 = 10;

/// Ouvre le pool de connexions, applique les migrations en attente et installe
/// les certifications embarquées si elles sont plus récentes que la base.
///
/// Réessaie quelques fois : juste après `docker compose up`, PostgreSQL peut
/// mettre quelques secondes à accepter les connexions.
pub async fn connect_and_migrate(database_url: &str) -> Result<PgPool, StartupError> {
    let mut attempt = 1;
    let pool = loop {
        match PgPoolOptions::new()
            .max_connections(10)
            .acquire_timeout(Duration::from_secs(5))
            .connect(database_url)
            .await
        {
            Ok(pool) => break pool,
            Err(err) if attempt < CONNECT_ATTEMPTS => {
                tracing::warn!(attempt, error = %err, "database not reachable yet, retrying in 2s");
                attempt += 1;
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            Err(err) => return Err(err.into()),
        }
    };
    hublot_core::repo::MIGRATOR.run(&pool).await?;
    // Un catalogue en retard n'empêche pas Hublot de servir : le prochain
    // démarrage, ou la visite hebdomadaire au registre, le rattrape.
    if let Err(err) = hublot_core::registry::install_embedded(&pool).await {
        tracing::warn!(error = %err, "embedded certifications not installed");
    }
    Ok(pool)
}
