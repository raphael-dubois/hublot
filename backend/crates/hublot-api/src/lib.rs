//! # hublot-api
//!
//! Binaire HTTP (Axum) qui implémente `docs/API_CONTRACT.md`. Il ne contient
//! que la « plomberie web » : configuration, routes, extracteurs (session,
//! JSON validé), conversion des erreurs. La logique métier vit dans
//! `hublot-core`.
//!
//! Le code est exposé comme bibliothèque pour que les tests d'intégration
//! (`tests/`) construisent l'application exactement comme `main.rs`.

pub mod alerts;
pub mod config;
pub mod error;
pub mod extract;
pub mod gate;
pub mod linkedin;
pub mod mcp;
pub mod postman;
pub mod routes;
pub mod session;
pub mod startup;
pub mod state;
pub mod upload;

pub use config::Config;
pub use state::AppState;
