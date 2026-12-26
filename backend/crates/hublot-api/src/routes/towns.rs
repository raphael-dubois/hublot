//! Communes proposées pendant la frappe (contrat, section 4.15). Elles sont dans
//! Hublot : aucun service n'est contacté.

use axum::routing::get;
use axum::{Json, Router};
use hublot_core::job_search::towns::{self, Town};
use serde::{Deserialize, Serialize};

use crate::extract::{AuthUser, QueryParams};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/towns", get(suggest))
}

#[derive(Debug, Deserialize)]
struct TownQuery {
    #[serde(default)]
    q: String,
}

#[derive(Debug, Serialize)]
struct Suggestions {
    items: Vec<&'static Town>,
}

/// `GET /api/towns` : un début de nom, ou de code postal.
async fn suggest(_user: AuthUser, QueryParams(query): QueryParams<TownQuery>) -> Json<Suggestions> {
    Json(Suggestions {
        items: towns::suggest(&query.q),
    })
}
