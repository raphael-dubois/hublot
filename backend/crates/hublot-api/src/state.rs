//! État partagé par tous les handlers (pool de connexions, configuration…).
//!
//! `AppState` est cloné à chaque requête : il ne contient que des `Arc` ou des
//! types déjà partagés en interne (comme `PgPool`), donc le clone est gratuit.

use std::sync::Arc;

use sqlx::PgPool;

use crate::config::Config;

/// État de l'application injecté dans les handlers via `State<AppState>`.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
}

impl AppState {
    /// Construit l'état à partir d'un pool déjà migré et de la configuration.
    pub fn new(pool: PgPool, config: Config) -> Self {
        Self {
            pool,
            config: Arc::new(config),
        }
    }
}
