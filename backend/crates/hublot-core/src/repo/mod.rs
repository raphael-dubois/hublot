//! Accès à la base PostgreSQL.
//!
//! Règles suivies par tous les sous-modules :
//! - une fonction publique = une requête SQL, facile à relire et à tester ;
//! - une écriture qui peut agrandir un compte passe par `storage::AccountWrite`,
//!   qui l'annule si le compte est plein ;
//! - requêtes non vérifiées à la compilation (`sqlx::query_as::<_, T>`), pour
//!   que `cargo build` fonctionne sans base de données ;
//! - toute requête sur une donnée utilisateur filtre par `user_id` (isolation :
//!   la donnée d'un autre utilisateur est introuvable, donc `404`).
//!
//! Ce module est volontairement isolé : la future app desktop pourra fournir
//! une implémentation SQLite des mêmes fonctions sans toucher au reste.

pub mod agent_secrets;
pub mod agents;
pub mod ai_settings;
pub mod application_messages;
pub mod applications;
pub mod assistant;
pub mod catalogue;
pub mod certifications;
pub mod email_alerts;
pub mod job_search;
pub mod mock_interviews;
pub mod notes;
pub mod notifications;
pub mod offer_comparisons;
pub mod pg_types;
pub mod priorities;
pub mod profiles;
pub mod push;
pub mod real_interviews;
pub mod saved_filters;
pub mod search_proposals;
pub mod sessions;
pub mod similar;
pub mod skills;
pub mod storage;
pub mod stories;
pub mod users;

use sqlx::PgPool;
use sqlx::migrate::Migrator;

/// Migrations embarquées dans le binaire (dossier `backend/migrations`).
/// Elles s'appliquent automatiquement au démarrage de l'API.
pub static MIGRATOR: Migrator = sqlx::migrate!("../../migrations");

/// Vérifie que la base répond (utilisé par `GET /api/health`).
pub async fn ping(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT 1").execute(pool).await.map(|_| ())
}

/// Motif `ILIKE` « contient » : les caractères spéciaux `%`, `_` et `\`
/// saisis par l'utilisateur sont échappés pour être cherchés tels quels.
pub(crate) fn like_pattern(search: &str) -> String {
    let mut pattern = String::with_capacity(search.len() + 2);
    pattern.push('%');
    for c in search.trim().chars() {
        if matches!(c, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(c);
    }
    pattern.push('%');
    pattern
}

#[cfg(test)]
mod tests {
    use super::like_pattern;

    #[test]
    fn like_pattern_escapes_wildcards() {
        assert_eq!(like_pattern(" rust "), "%rust%");
        assert_eq!(like_pattern("100%_ok"), "%100\\%\\_ok%");
    }
}
