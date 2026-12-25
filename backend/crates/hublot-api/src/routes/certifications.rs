//! Certifications conseillées, préparées et obtenues (contrat, section 4.14).

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use hublot_core::ai::certifications;
use hublot_core::domain::Page;
use hublot_core::domain::certification::{
    Certification, CertificationChoice, CertificationQuery, CertificationsOverview,
    UserCertification,
};
use hublot_core::repo;

use crate::error::ApiResult;
use crate::extract::{AuthUser, JsonBody, QueryParams};
use crate::state::AppState;

/// Routes des certifications.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/certifications", get(list))
        .route("/api/certifications/recommend", post(recommend))
        .route("/api/certifications/search", get(search))
        .route("/api/certifications/{id}", put(choose).delete(remove))
}

/// `GET /api/certifications`.
async fn list(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<CertificationsOverview>> {
    Ok(Json(
        repo::certifications::overview(&state.pool, auth_user.id()).await?,
    ))
}

/// `POST /api/certifications/recommend` 🤖 : remplace les conseils.
async fn recommend(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> ApiResult<Json<CertificationsOverview>> {
    Ok(Json(
        certifications::recommend(&state.pool, &state.ai, &auth_user.user).await?,
    ))
}

/// `GET /api/certifications/search?q=` : cherche dans tout le catalogue.
async fn search(
    State(state): State<AppState>,
    _auth_user: AuthUser,
    QueryParams(query): QueryParams<CertificationQuery>,
) -> ApiResult<Json<Page<Certification>>> {
    let q = query.validate()?;
    Ok(Json(repo::catalogue::search(&state.pool, &q).await?))
}

/// `PUT /api/certifications/{id}` : prévue, obtenue ou écartée.
async fn choose(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<String>,
    JsonBody(choice): JsonBody<CertificationChoice>,
) -> ApiResult<Json<UserCertification>> {
    let status = choice.validate()?;
    Ok(Json(
        repo::certifications::choose(&state.pool, auth_user.id(), &id, status).await?,
    ))
}

/// `DELETE /api/certifications/{id}` → `204`.
async fn remove(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    repo::certifications::remove(&state.pool, auth_user.id(), &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
