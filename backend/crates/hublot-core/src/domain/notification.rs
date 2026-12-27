//! Notifications (contrat, section 4.16) : ce que Hublot a à dire à la personne,
//! écrit une fois et affiché partout, dans Hublot comme sur un téléphone.
//!
//! Rien n'y est propre à une fonction : un sujet, deux textes et une page à ouvrir.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::enums::NotificationKind;
use crate::domain::serde_ext::{utc_seconds, utc_seconds_opt};

/// Notification, telle que renvoyée par l'API.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
pub struct Notification {
    pub id: Uuid,
    pub kind: NotificationKind,
    pub title: String,
    pub body: String,
    /// Page à ouvrir dans Hublot, qui commence par `/app/`.
    pub link: String,
    #[serde(serialize_with = "utc_seconds")]
    pub created_at: DateTime<Utc>,
    #[serde(serialize_with = "utc_seconds_opt")]
    pub read_at: Option<DateTime<Utc>>,
}

/// Notification à écrire.
#[derive(Debug, Clone)]
pub struct NewNotification {
    pub kind: NotificationKind,
    pub title: String,
    pub body: String,
    pub link: String,
}

/// Réponse de `GET /api/notifications`.
#[derive(Debug, Clone, Serialize)]
pub struct Notifications {
    pub items: Vec<Notification>,
    /// Toutes les non lues, même celles que `items` ne montre pas.
    pub unread: i64,
}

/// Corps de `POST /api/notifications/read`. Sans `ids`, toutes sont lues.
#[derive(Debug, Deserialize)]
pub struct ReadInput {
    #[serde(default)]
    pub ids: Option<Vec<Uuid>>,
}
