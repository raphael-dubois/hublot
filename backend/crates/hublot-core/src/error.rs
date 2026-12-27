//! Erreur métier unique de Hublot (`CoreError`).
//!
//! Chaque variante correspond à un code d'erreur du contrat d'API. Le crate
//! `hublot-api` se charge seulement de la traduire en statut HTTP : ainsi la
//! future application desktop peut réutiliser les mêmes erreurs sans Axum.

use std::collections::BTreeMap;

use crate::messages;

/// Erreurs de validation : nom du champ -> message lisible.
pub type FieldErrors = BTreeMap<String, String>;

/// Erreur métier, convertible en réponse `{ "error": { code, message, details } }`.
#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("validation failed: {0:?}")]
    Validation(FieldErrors),
    #[error("missing or expired session")]
    Unauthenticated,
    #[error("invalid credentials")]
    InvalidCredentials,
    #[error("resource not found")]
    NotFound,
    #[error("conflict: {0}")]
    Conflict(&'static str),
    #[error("note is private")]
    NotePrivate,
    #[error("interview already finished")]
    InterviewFinished,
    #[error("linkedin is not configured")]
    LinkedinDisabled,
    #[error("linkedin account already linked to another user")]
    LinkedinAlreadyLinked,
    #[error("cannot unlink the only login method")]
    CannotUnlinkOnlyLogin,
    #[error("local ai is only available on desktop")]
    LocalAiDesktopOnly,
    #[error("no personal gemini key stored")]
    AiNotConfigured,
    #[error("gemini api key rejected by provider")]
    AiKeyInvalid,
    /// Le détail (anglais, technique) est journalisé mais jamais renvoyé au client.
    #[error("ai provider error: {0}")]
    AiProvider(String),
    /// Comme [`Self::AiProvider`] : le détail reste dans les journaux.
    #[error("job search service error: {0}")]
    JobSearchUnavailable(String),
    #[error("job search is not open to this account")]
    JobSearchReserved,
    /// Comme [`Self::AiProvider`] : le détail reste dans les journaux.
    #[error("mail service error: {0}")]
    MailUnavailable(String),
    #[error("payload too large")]
    PayloadTooLarge,
    #[error("unsupported media type")]
    UnsupportedMedia,
    #[error("too many requests at the same time")]
    RateLimited,
    #[error("database error: {0}")]
    Database(#[from] sqlx::Error),
    #[error("internal error: {0}")]
    Internal(String),
}

impl CoreError {
    /// Raccourci pour une erreur de validation sur un seul champ.
    pub fn field(field: &str, message: &str) -> Self {
        let mut errors = FieldErrors::new();
        errors.insert(field.to_owned(), message.to_owned());
        Self::Validation(errors)
    }

    /// Code stable du contrat (`error.code`).
    pub fn code(&self) -> &'static str {
        match self {
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::Unauthenticated | Self::InvalidCredentials => "UNAUTHENTICATED",
            Self::NotFound => "NOT_FOUND",
            Self::Conflict(_) => "CONFLICT",
            Self::NotePrivate => "NOTE_PRIVATE",
            Self::InterviewFinished => "INTERVIEW_FINISHED",
            Self::LinkedinDisabled => "LINKEDIN_DISABLED",
            Self::LinkedinAlreadyLinked => "LINKEDIN_ALREADY_LINKED",
            Self::CannotUnlinkOnlyLogin => "CANNOT_UNLINK_ONLY_LOGIN",
            Self::LocalAiDesktopOnly => "LOCAL_AI_DESKTOP_ONLY",
            Self::AiNotConfigured => "AI_NOT_CONFIGURED",
            Self::AiKeyInvalid => "AI_KEY_INVALID",
            Self::AiProvider(_) => "AI_PROVIDER_ERROR",
            Self::JobSearchUnavailable(_) => "JOB_SEARCH_UNAVAILABLE",
            Self::JobSearchReserved => "JOB_SEARCH_RESERVED",
            Self::MailUnavailable(_) => "MAIL_UNAVAILABLE",
            Self::PayloadTooLarge => "PAYLOAD_TOO_LARGE",
            Self::UnsupportedMedia => "UNSUPPORTED_MEDIA",
            Self::RateLimited => "RATE_LIMITED",
            Self::Database(_) | Self::Internal(_) => "INTERNAL",
        }
    }

    /// Message en français, affichable tel quel (`error.message`).
    pub fn user_message(&self) -> &'static str {
        use messages::error as m;
        match self {
            Self::Validation(_) => m::VALIDATION,
            Self::Unauthenticated => m::UNAUTHENTICATED,
            Self::InvalidCredentials => m::INVALID_CREDENTIALS,
            Self::NotFound => m::NOT_FOUND,
            Self::Conflict(message) => message,
            Self::NotePrivate => m::NOTE_PRIVATE,
            Self::InterviewFinished => m::INTERVIEW_FINISHED,
            Self::LinkedinDisabled => m::LINKEDIN_DISABLED,
            Self::LinkedinAlreadyLinked => m::LINKEDIN_ALREADY_LINKED,
            Self::CannotUnlinkOnlyLogin => m::CANNOT_UNLINK_ONLY_LOGIN,
            Self::LocalAiDesktopOnly => m::LOCAL_AI_DESKTOP_ONLY,
            Self::AiNotConfigured => m::AI_NOT_CONFIGURED,
            Self::AiKeyInvalid => m::AI_KEY_INVALID,
            Self::AiProvider(_) => m::AI_PROVIDER_ERROR,
            Self::JobSearchUnavailable(_) => m::JOB_SEARCH_UNAVAILABLE,
            Self::JobSearchReserved => m::JOB_SEARCH_RESERVED,
            Self::MailUnavailable(_) => m::MAIL_UNAVAILABLE,
            Self::PayloadTooLarge => m::PAYLOAD_TOO_LARGE,
            Self::UnsupportedMedia => m::UNSUPPORTED_MEDIA,
            Self::RateLimited => m::RATE_LIMITED,
            Self::Database(_) | Self::Internal(_) => m::INTERNAL,
        }
    }

    /// Détails par champ, uniquement pour `VALIDATION_ERROR`.
    pub fn details(&self) -> Option<&FieldErrors> {
        match self {
            Self::Validation(errors) => Some(errors),
            _ => None,
        }
    }
}

/// Résultat standard du cœur métier.
pub type CoreResult<T> = Result<T, CoreError>;

/// Accumule les erreurs de validation champ par champ, pour toutes les
/// renvoyer d'un coup (meilleure expérience que « une erreur à la fois »).
#[derive(Debug, Default)]
pub struct Validator {
    errors: FieldErrors,
}

impl Validator {
    /// Crée un validateur vide.
    pub fn new() -> Self {
        Self::default()
    }

    /// Enregistre une erreur (la première erreur d'un champ est conservée).
    pub fn add(&mut self, field: &str, message: &str) {
        self.errors
            .entry(field.to_owned())
            .or_insert_with(|| message.to_owned());
    }

    /// Enregistre une erreur si `condition` est fausse.
    pub fn check(&mut self, condition: bool, field: &str, message: &str) {
        if !condition {
            self.add(field, message);
        }
    }

    /// Vrai si aucune erreur n'a été enregistrée.
    pub fn is_valid(&self) -> bool {
        self.errors.is_empty()
    }

    /// Termine la validation : `Ok(())` ou `CoreError::Validation`.
    pub fn finish(self) -> CoreResult<()> {
        if self.errors.is_empty() {
            Ok(())
        } else {
            Err(CoreError::Validation(self.errors))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validator_keeps_first_error_per_field() {
        let mut validator = Validator::new();
        validator.add("email", "first");
        validator.add("email", "second");
        validator.check(true, "password", "never");
        let err = validator.finish().unwrap_err();
        let details = err.details().unwrap();
        assert_eq!(details.get("email").map(String::as_str), Some("first"));
        assert!(!details.contains_key("password"));
        assert_eq!(err.code(), "VALIDATION_ERROR");
    }

    #[test]
    fn invalid_credentials_share_the_unauthenticated_code() {
        assert_eq!(CoreError::InvalidCredentials.code(), "UNAUTHENTICATED");
        assert_ne!(
            CoreError::InvalidCredentials.user_message(),
            CoreError::Unauthenticated.user_message()
        );
    }
}
