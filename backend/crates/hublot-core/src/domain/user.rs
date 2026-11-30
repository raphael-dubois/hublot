//! Compte utilisateur (`User` du contrat) et saisies liées à l'authentification.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::serde_ext::utc_seconds;
use crate::domain::validate::{self, required_text};
use crate::error::{CoreResult, Validator};
use crate::messages::field as msg;

/// Longueur minimale d'un mot de passe (contrat : ≥ 10 caractères).
pub const PASSWORD_MIN_CHARS: usize = 10;
/// Longueur maximale : évite de faire hacher des mégaoctets par Argon2.
pub const PASSWORD_MAX_CHARS: usize = 256;
/// Longueur maximale du nom affiché (contrat : 1 à 80 caractères).
pub const DISPLAY_NAME_MAX_CHARS: usize = 80;

/// Utilisateur tel que renvoyé par l'API (jamais le hash du mot de passe).
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub has_password: bool,
    pub linkedin_connected: bool,
    pub onboarding_completed: bool,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
}

/// Corps de `POST /api/auth/register`.
#[derive(Debug, Deserialize)]
pub struct RegisterInput {
    pub email: Option<String>,
    pub password: Option<String>,
    pub display_name: Option<String>,
}

/// Inscription validée : e-mail normalisé en minuscules, nom nettoyé.
#[derive(Debug)]
pub struct Registration {
    pub email: String,
    pub password: String,
    pub display_name: String,
}

impl RegisterInput {
    /// Vérifie les règles du contrat et renvoie toutes les erreurs d'un coup.
    pub fn validate(self) -> CoreResult<Registration> {
        let mut validator = Validator::new();
        let email = validate_email(&mut validator, self.email);
        let password = validate_new_password(&mut validator, "password", self.password);
        let display_name = validate_display_name(&mut validator, self.display_name);
        validator.finish()?;
        Ok(Registration {
            email,
            password,
            display_name,
        })
    }
}

/// Corps de `POST /api/auth/login`.
#[derive(Debug, Deserialize)]
pub struct LoginInput {
    pub email: Option<String>,
    pub password: Option<String>,
}

/// Identifiants de connexion validés (forme seulement, pas leur exactitude).
#[derive(Debug)]
pub struct Credentials {
    pub email: String,
    pub password: String,
}

impl LoginInput {
    /// Vérifie que les deux champs sont présents.
    pub fn validate(self) -> CoreResult<Credentials> {
        let mut validator = Validator::new();
        let email = normalize_email(self.email.as_deref().unwrap_or_default());
        validator.check(!email.is_empty(), "email", msg::REQUIRED);
        let password = self.password.unwrap_or_default();
        validator.check(!password.is_empty(), "password", msg::REQUIRED);
        validator.finish()?;
        Ok(Credentials { email, password })
    }
}

/// Corps de `PATCH /api/account`.
#[derive(Debug, Deserialize)]
pub struct AccountPatch {
    pub display_name: Option<String>,
}

impl AccountPatch {
    /// Renvoie le nouveau nom affiché validé (ou `None` s'il n'est pas modifié).
    pub fn validate(self) -> CoreResult<Option<String>> {
        let Some(name) = self.display_name else {
            return Ok(None);
        };
        let mut validator = Validator::new();
        let name = validate_display_name(&mut validator, Some(name));
        validator.finish()?;
        Ok(Some(name))
    }
}

/// Corps de `POST /api/auth/password`.
#[derive(Debug, Deserialize)]
pub struct PasswordChangeInput {
    pub current_password: Option<String>,
    pub new_password: Option<String>,
}

/// Changement de mot de passe validé.
#[derive(Debug)]
pub struct PasswordChange {
    /// Mot de passe actuel (présent quand le compte en a déjà un).
    pub current_password: Option<String>,
    pub new_password: String,
}

impl PasswordChangeInput {
    /// `current_password` est obligatoire quand le compte a déjà un mot de passe
    /// (un compte créé via LinkedIn peut en définir un sans en fournir).
    pub fn validate(self, has_password: bool) -> CoreResult<PasswordChange> {
        let mut validator = Validator::new();
        let current_password = self.current_password.filter(|p| !p.is_empty());
        if has_password && current_password.is_none() {
            validator.add("current_password", msg::REQUIRED);
        }
        let new_password = validate_new_password(&mut validator, "new_password", self.new_password);
        validator.finish()?;
        Ok(PasswordChange {
            current_password,
            new_password,
        })
    }
}

/// Mot de confirmation exigé pour supprimer un compte.
pub const DELETE_CONFIRMATION: &str = "SUPPRIMER";

/// Corps de `DELETE /api/account` : `{ "confirm": "SUPPRIMER" }`.
#[derive(Debug, Deserialize)]
pub struct DeleteAccountInput {
    pub confirm: Option<String>,
}

impl DeleteAccountInput {
    /// Refuse la suppression sans la confirmation exacte.
    pub fn validate(self) -> CoreResult<()> {
        let mut validator = Validator::new();
        validator.check(
            self.confirm.as_deref() == Some(DELETE_CONFIRMATION),
            "confirm",
            msg::CONFIRM_DELETE,
        );
        validator.finish()
    }
}

/// E-mail comparé sans tenir compte de la casse ni des espaces autour.
pub fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

fn validate_email(validator: &mut Validator, email: Option<String>) -> String {
    let email = normalize_email(email.as_deref().unwrap_or_default());
    if email.is_empty() {
        validator.add("email", msg::REQUIRED);
    } else if !validate::is_valid_email(&email) {
        validator.add("email", msg::INVALID_EMAIL);
    }
    email
}

/// Règles d'un nouveau mot de passe (inscription ou changement).
pub fn validate_new_password(
    validator: &mut Validator,
    field: &str,
    password: Option<String>,
) -> String {
    let password = password.unwrap_or_default();
    let length = password.chars().count();
    if password.is_empty() {
        validator.add(field, msg::REQUIRED);
    } else if length < PASSWORD_MIN_CHARS {
        validator.add(field, msg::PASSWORD_TOO_SHORT);
    } else if length > PASSWORD_MAX_CHARS {
        validator.add(field, msg::PASSWORD_TOO_LONG);
    }
    password
}

fn validate_display_name(validator: &mut Validator, name: Option<String>) -> String {
    let mut field_validator = Validator::new();
    let name = required_text(
        &mut field_validator,
        "display_name",
        name,
        DISPLAY_NAME_MAX_CHARS,
    );
    if !field_validator.is_valid() {
        validator.add("display_name", msg::DISPLAY_NAME_LENGTH);
    }
    name
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_normalizes_email_and_name() {
        let input = RegisterInput {
            email: Some("  Alex@Example.COM ".into()),
            password: Some("correct horse battery".into()),
            display_name: Some("  Alex Martin ".into()),
        };
        let registration = input.validate().unwrap();
        assert_eq!(registration.email, "alex@example.com");
        assert_eq!(registration.display_name, "Alex Martin");
    }

    #[test]
    fn registration_reports_every_invalid_field() {
        let input = RegisterInput {
            email: Some("not-an-email".into()),
            password: Some("short".into()),
            display_name: Some("x".repeat(81)),
        };
        let err = input.validate().unwrap_err();
        let details = err.details().unwrap();
        assert_eq!(details.len(), 3);
        assert_eq!(details["password"], msg::PASSWORD_TOO_SHORT);
    }
}
