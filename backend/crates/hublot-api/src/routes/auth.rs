//! Authentification par e-mail et mot de passe (contrat, section 4.2).
//!
//! Le hachage Argon2 est volontairement lent (protection contre la force
//! brute) : il est exécuté dans `spawn_blocking` pour ne pas bloquer les
//! autres requêtes servies par le même thread.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum_extra::extract::cookie::CookieJar;
use hublot_core::domain::user::{LoginInput, RegisterInput, User};
use hublot_core::repo::users::{NewUser, UserCredentials};
use hublot_core::{CoreError, CoreResult, auth, repo};

use crate::error::{ApiError, ApiResult};
use crate::extract::{AuthUser, JsonBody};
use crate::session;
use crate::state::AppState;

/// Exécute un calcul coûteux (Argon2) hors de la boucle asynchrone.
pub async fn run_blocking<T, F>(task: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce() -> CoreResult<T> + Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|err| ApiError(CoreError::Internal(format!("blocking task failed: {err}"))))?
        .map_err(ApiError)
}

/// `POST /api/auth/register` : crée le compte et son profil vide, puis ouvre
/// une session. `409 CONFLICT` si l'e-mail est déjà utilisé.
pub async fn register(
    State(state): State<AppState>,
    jar: CookieJar,
    JsonBody(input): JsonBody<RegisterInput>,
) -> ApiResult<(CookieJar, (StatusCode, Json<User>))> {
    let registration = input.validate()?;
    let password = registration.password.clone();
    let password_hash = run_blocking(move || auth::hash_password(&password)).await?;

    let mut tx = state.pool.begin().await?;
    let user = repo::users::create(
        &mut *tx,
        &NewUser {
            email: &registration.email,
            password_hash: Some(&password_hash),
            display_name: &registration.display_name,
            avatar_url: None,
            linkedin_sub: None,
        },
    )
    .await?;
    repo::profiles::create_empty(&mut *tx, user.id).await?;
    let cookie = session::open(&mut *tx, &state.config, user.id).await?;
    tx.commit().await?;

    tracing::info!(user_id = %user.id, "account created");
    Ok((jar.add(cookie), (StatusCode::CREATED, Json(user))))
}

/// `POST /api/auth/login` : même réponse `401` pour un e-mail inconnu et
/// pour un mot de passe faux, et même temps de calcul dans les deux cas.
pub async fn login(
    State(state): State<AppState>,
    jar: CookieJar,
    JsonBody(input): JsonBody<LoginInput>,
) -> ApiResult<(CookieJar, Json<User>)> {
    let credentials = input.validate()?;
    let found = repo::users::find_credentials_by_email(&state.pool, &credentials.email).await?;
    let password = credentials.password;

    let user_id = run_blocking(move || {
        Ok(match found {
            Some(UserCredentials {
                id,
                password_hash: Some(hash),
            }) => auth::verify_password(&password, &hash).then_some(id),
            // Compte LinkedIn sans mot de passe, ou e-mail inconnu.
            _ => {
                auth::burn_password_check(&password);
                None
            }
        })
    })
    .await?
    .ok_or(ApiError(CoreError::InvalidCredentials))?;

    let user = repo::users::find_by_id(&state.pool, user_id)
        .await?
        .ok_or(ApiError(CoreError::InvalidCredentials))?;
    repo::sessions::delete_expired_for_user(&state.pool, user.id).await?;
    let cookie = session::open(&state.pool, &state.config, user.id).await?;
    Ok((jar.add(cookie), Json(user)))
}

/// `POST /api/auth/logout` : supprime la session et efface le cookie.
pub async fn logout(
    State(state): State<AppState>,
    jar: CookieJar,
    auth_user: AuthUser,
) -> ApiResult<(CookieJar, StatusCode)> {
    repo::sessions::delete(&state.pool, &auth_user.token_hash).await?;
    Ok((
        jar.add(session::removal_cookie(&state.config)),
        StatusCode::NO_CONTENT,
    ))
}

/// `GET /api/auth/me` : l'utilisateur de la session courante.
pub async fn me(auth_user: AuthUser) -> Json<User> {
    Json(auth_user.user)
}
