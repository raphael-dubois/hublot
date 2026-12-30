//! Espace occupé par un compte, et sa limite.
//!
//! Tous les comptes partagent le disque du serveur, et l'export d'un compte doit
//! tenir dans la mémoire de l'API : chacun dispose donc de la même place.

use sqlx::{PgExecutor, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::error::{CoreError, CoreResult};
use crate::messages::error as msg;

/// Espace accordé à chaque compte : 10 Mo de texte, soit des milliers de pages.
pub const MAX_ACCOUNT_BYTES: i64 = 10 * 1024 * 1024;

/// Octets occupés par un compte : ses textes, plus 512 octets par ligne
/// (identifiants, dates, index), pour que des milliers de lignes presque vides
/// comptent aussi.
///
/// `octet_length` donne la taille réelle d'un texte sans le lire : le calcul
/// reste rapide sur un gros compte. Les colonnes JSON, écrites par l'IA, sont
/// comptées à leur taille sur le disque. Le profil et l'empreinte des conseils de
/// certifications n'y figurent pas : une seule ligne par compte, déjà bornée. Les
/// colonnes que PostgreSQL calcule pour la recherche non plus : la personne n'y
/// peut rien. Ni les offres trouvées par les recherches d'emploi, ni les notifications,
/// ni les mots des agents : Hublot les écrit et les efface dans des limites fixes.
const USED_BYTES: &str = "\
SELECT \
  (SELECT coalesce(sum(512 + octet_length(title) + octet_length(content) \
     + octet_length(array_to_string(tags, ''))), 0) \
   FROM notes WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(company) + octet_length(job_title) \
     + coalesce(octet_length(offer_url), 0) + coalesce(octet_length(offer_text), 0) \
     + coalesce(octet_length(location), 0) + coalesce(octet_length(salary), 0) \
     + coalesce(octet_length(notes), 0) + coalesce(pg_column_size(match_analysis), 0)), 0) \
   FROM applications WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(title) + octet_length(situation) \
     + octet_length(task) + octet_length(action) + octet_length(result) \
     + octet_length(array_to_string(skills, ''))), 0) \
   FROM career_stories WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(key) + octet_length(name) \
     + coalesce(pg_column_size(plan), 0)), 0) \
   FROM tracked_skills WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + coalesce(octet_length(reason), 0) \
     + octet_length(array_to_string(skills, ''))), 0) \
   FROM user_certifications WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(name) + octet_length(query)), 0) \
   FROM saved_filters WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(summary) + pg_column_size(points) \
     + octet_length(array_to_string(questions, ''))), 0) \
   FROM offer_comparisons WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + coalesce(octet_length(subject), 0) + octet_length(body)), 0) \
   FROM application_messages WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(company) + coalesce(octet_length(questions_asked), 0) \
     + coalesce(octet_length(went_well), 0) + coalesce(octet_length(went_badly), 0)), 0) \
   FROM real_interviews WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + pg_column_size(interviewer) \
     + octet_length(array_to_string(focus_skills, '')) \
     + coalesce(pg_column_size(evaluation), 0)), 0) \
   FROM mock_interviews WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(turn.question_text) \
     + coalesce(octet_length(turn.answer_transcript), 0) \
     + coalesce(octet_length(turn.interviewer_note), 0)), 0) \
   FROM mock_interview_turns turn JOIN mock_interviews interview ON interview.id = turn.interview_id \
   WHERE interview.user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(title)), 0) \
   FROM assistant_conversations WHERE user_id = $1) \
+ (SELECT coalesce(sum(512 + octet_length(message.content)), 0) \
   FROM assistant_messages message \
   JOIN assistant_conversations conversation ON conversation.id = message.conversation_id \
   WHERE conversation.user_id = $1)";

/// Octets actuellement occupés par le compte.
pub async fn used_bytes(executor: impl PgExecutor<'_>, user_id: Uuid) -> CoreResult<i64> {
    Ok(sqlx::query_scalar(USED_BYTES)
        .bind(user_id)
        .fetch_one(executor)
        .await?)
}

/// Refuse d'aller plus loin si le compte est plein. À appeler avant une action
/// de l'IA, pour ne pas dépenser le quota Gemini de la personne pour rien.
pub async fn ensure_room(pool: &PgPool, user_id: Uuid) -> CoreResult<()> {
    if used_bytes(pool, user_id).await? >= MAX_ACCOUNT_BYTES {
        return Err(CoreError::Conflict(msg::STORAGE_FULL));
    }
    Ok(())
}

/// Écriture qui peut agrandir un compte : une transaction, annulée si elle fait
/// dépasser la limite.
pub struct AccountWrite {
    pub tx: Transaction<'static, Postgres>,
    user_id: Uuid,
    used_before: i64,
}

impl AccountWrite {
    /// Commence l'écriture. Le compte reste verrouillé jusqu'à la fin : plusieurs
    /// requêtes envoyées ensemble passent l'une après l'autre, et ne peuvent pas
    /// profiter toutes de la même place libre.
    pub async fn begin(pool: &PgPool, user_id: Uuid) -> CoreResult<Self> {
        let mut tx = pool.begin().await?;
        // `NO KEY` : les autres tables peuvent continuer de référencer le compte.
        sqlx::query("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE")
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
        let used_before = used_bytes(&mut *tx, user_id).await?;
        Ok(Self {
            tx,
            user_id,
            used_before,
        })
    }

    /// Enregistre l'écriture, ou l'annule avec `409 CONFLICT` si elle dépasse la
    /// limite. Une modification qui n'agrandit pas un compte déjà plein reste
    /// permise : raccourcir une note, changer le statut d'une candidature…
    pub async fn commit(mut self) -> CoreResult<()> {
        let used = used_bytes(&mut *self.tx, self.user_id).await?;
        if used > MAX_ACCOUNT_BYTES && used > self.used_before {
            // La transaction est annulée quand `self` disparaît.
            return Err(CoreError::Conflict(msg::STORAGE_FULL));
        }
        Ok(self.tx.commit().await?)
    }
}
