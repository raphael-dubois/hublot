//! Point d'entrée du serveur Hublot : lit la configuration, prépare la base
//! (migrations automatiques), puis sert l'API jusqu'à Ctrl+C / SIGTERM.

use std::io::IsTerminal;
use std::net::SocketAddr;
use std::process::ExitCode;

use hublot_api::{AppState, Config, alerts, postman, routes, startup};
use hublot_core::registry;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> ExitCode {
    // `.env` est facultatif : en Docker, les variables viennent de l'environnement.
    let _ = dotenvy::dotenv();
    init_tracing();

    let config = match Config::from_env() {
        Ok(config) => config,
        Err(err) => {
            tracing::error!(error = %err, "invalid configuration, see backend/.env.example");
            return ExitCode::FAILURE;
        }
    };
    if config.using_dev_encryption_key {
        tracing::warn!(
            "ENCRYPTION_KEY is empty: using the fixed development key. Never do this in production."
        );
    }
    if config.ai_mock_mode() {
        tracing::info!("AI demo mode: users without a Gemini key get deterministic mock answers");
    }
    tracing::info!(?config, "configuration loaded");

    let pool = match startup::connect_and_migrate(&config.database_url).await {
        Ok(pool) => pool,
        Err(err) => {
            tracing::error!(error = %err, "startup failed (is `docker compose up -d db` running?)");
            return ExitCode::FAILURE;
        }
    };
    tracing::info!("database ready, migrations applied");

    let address = SocketAddr::new(config.api_host, config.api_port);
    let state = AppState::new(pool.clone(), config);
    // En production, le serveur travaille aussi quand Hublot est fermé : il tient le
    // registre des certifications à jour, relance les recherches d'offres et porte ce
    // qu'elles trouvent sur les téléphones et par e-mail. Ailleurs, rien de tout cela :
    // ni les tests ni le développement ne contactent un service.
    if state.config.is_production() {
        tokio::spawn(registry::keep_fresh(pool));
        tokio::spawn(alerts::watch(state.clone()));
        tokio::spawn(postman::watch(state.clone()));
    }

    let app = routes::router(state);
    let listener = match TcpListener::bind(address).await {
        Ok(listener) => listener,
        Err(err) => {
            tracing::error!(%address, error = %err, "cannot bind the HTTP port");
            return ExitCode::FAILURE;
        }
    };
    tracing::info!("Hublot API listening on http://{address}");

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        tracing::error!(error = %err, "server error");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

/// Logs lisibles ; niveau réglable avec `RUST_LOG` (par exemple `RUST_LOG=debug`).
/// Les couleurs ne sont activées que dans un vrai terminal (pas dans `docker logs`).
fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("hublot_api=info,hublot_core=info,tower_http=info"));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_ansi(std::io::stdout().is_terminal())
        .init();
}

/// Attend Ctrl+C (ou SIGTERM sous Unix, envoyé par `docker stop`).
async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
    tracing::info!("shutdown signal received");
}
