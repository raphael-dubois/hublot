//! Tableau de bord (`GET /api/dashboard`).

use serde::Serialize;

use crate::domain::application::Application;
use crate::domain::interview::{MockInterview, RealInterview};

/// Nombre de candidatures par statut (toujours les six clés du contrat).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ApplicationsByStatus {
    pub wishlist: i64,
    pub applied: i64,
    pub interview: i64,
    pub offer: i64,
    pub rejected: i64,
    pub accepted: i64,
}

/// Réponse de `GET /api/dashboard`.
#[derive(Debug, Clone, Serialize)]
pub struct Dashboard {
    pub applications_by_status: ApplicationsByStatus,
    /// Candidatures `applied` dont la date de relance est passée ou du jour.
    pub follow_ups_due: Vec<Application>,
    /// Entretiens réels à venir (date du jour ou future), au plus 5.
    pub upcoming_real_interviews: Vec<RealInterview>,
    /// Dernière simulation commencée.
    pub last_mock_interview: Option<MockInterview>,
    pub stories_count: i64,
    /// Notes créées depuis le lundi de la semaine en cours (UTC).
    pub notes_this_week: i64,
}
