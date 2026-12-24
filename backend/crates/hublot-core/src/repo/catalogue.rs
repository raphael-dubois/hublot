//! Catalogue des certifications, commun à tous les comptes : tables
//! `certifications`, `registry_jobs` et `certification_sources`.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::domain::certification::{Certification, search_text};
use crate::domain::{CertificationSource, Page};
use crate::error::CoreResult;
use crate::registry::shortlist::Candidate;
use crate::registry::{Extract, Job};

/// Nombre maximal de résultats d'une recherche.
const SEARCH_LIMIT: i64 = 20;
/// Une certification qui expire plus tôt n'est pas conseillée : il faut le
/// temps de s'y préparer.
const MIN_DAYS_LEFT: i32 = 90;
/// Thèmes gardés pour un métier.
const MAX_JOB_TOPICS: i64 = 5;

/// Vrai si la certification est encore au registre. La date d'échéance compte
/// aussi : un catalogue en retard ne doit pas présenter une fiche expirée.
macro_rules! is_active {
    () => {
        "(c.active AND coalesce(c.valid_until >= CURRENT_DATE, true))"
    };
}

macro_rules! certification_columns {
    () => {
        concat!(
            "c.id, c.source, c.title, c.issuer, c.url, c.topics, c.valid_until, ",
            crate::repo::catalogue::is_active!(),
            " AS active"
        )
    };
}

pub(crate) use {certification_columns, is_active};

/// Racines françaises d'un texte. Avec ses accents, pour réunir « comptable » et
/// « comptabilité » ; sans, pour trouver aussi « comptabilite ».
macro_rules! roots {
    ($text:literal) => {
        concat!(
            "tsvector_to_array(to_tsvector('french', ",
            $text,
            ") || to_tsvector('french', unaccent(",
            $text,
            ")))"
        )
    };
}

/// Remplace le contenu d'une source, en une seule transaction. Faux, sans rien
/// changer, si la base est déjà aussi récente.
///
/// Une certification absente du nouveau contenu devient inactive : elle n'est
/// jamais supprimée, car une personne peut l'avoir obtenue.
pub async fn store(
    pool: &PgPool,
    source: CertificationSource,
    extract: &Extract,
) -> CoreResult<bool> {
    let mut tx = pool.begin().await?;
    // Cette ligne sert aussi de verrou : deux mises à jour ne se croisent pas.
    let newer = sqlx::query(
        "INSERT INTO certification_sources (source, published_on) VALUES ($1, $2) \
         ON CONFLICT (source) DO UPDATE SET published_on = EXCLUDED.published_on \
         WHERE certification_sources.published_on < EXCLUDED.published_on",
    )
    .bind(source)
    .bind(extract.published_on)
    .execute(&mut *tx)
    .await?;
    if newer.rows_affected() == 0 {
        return Ok(false);
    }

    let entries = &extract.certifications;
    let column = |value: fn(&crate::registry::Entry) -> String| -> Vec<String> {
        entries.iter().map(value).collect()
    };
    let ids = column(|entry| entry.id.clone());
    // Seules les lignes qui changent sont écrites : la carte SD d'un Raspberry
    // Pi s'use à chaque écriture.
    sqlx::query(concat!(
        "INSERT INTO certifications \
           (id, source, title, issuer, url, topics, valid_until, partners, search_text, roots) \
         SELECT id, $1, title, issuer, url, string_to_array(topics, '|'), valid_until, partners, \
           search_text, ",
        roots!("title || ' , ' || replace(topics, '|', ' , ')"),
        " FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::date[], \
           $8::int[], $9::text[]) \
           AS new (id, title, issuer, url, topics, valid_until, partners, search_text) \
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, issuer = EXCLUDED.issuer, \
           url = EXCLUDED.url, topics = EXCLUDED.topics, valid_until = EXCLUDED.valid_until, \
           partners = EXCLUDED.partners, search_text = EXCLUDED.search_text, \
           roots = EXCLUDED.roots, active = true \
         WHERE (certifications.title, certifications.issuer, certifications.url, \
           certifications.topics, certifications.valid_until, certifications.partners, \
           certifications.search_text, certifications.roots, certifications.active) \
           IS DISTINCT FROM (EXCLUDED.title, EXCLUDED.issuer, EXCLUDED.url, EXCLUDED.topics, \
           EXCLUDED.valid_until, EXCLUDED.partners, EXCLUDED.search_text, EXCLUDED.roots, true)"
    ))
    .bind(source)
    .bind(&ids)
    .bind(column(|entry| entry.title.clone()))
    .bind(
        entries
            .iter()
            .map(|entry| entry.issuer.clone())
            .collect::<Vec<Option<String>>>(),
    )
    .bind(column(|entry| entry.page()))
    .bind(column(|entry| entry.topics.join("|")))
    .bind(
        entries
            .iter()
            .map(|entry| entry.valid_until)
            .collect::<Vec<Option<NaiveDate>>>(),
    )
    .bind(
        entries
            .iter()
            .map(|entry| entry.partners)
            .collect::<Vec<i32>>(),
    )
    .bind(column(|entry| {
        let issuer = entry.issuer.as_deref().unwrap_or_default();
        search_text(&format!(
            "{} {issuer} {} {}",
            entry.title,
            entry.topics.join(" "),
            entry.id
        ))
    }))
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE certifications SET active = false \
         WHERE source = $1 AND active AND id <> ALL($2)",
    )
    .bind(source)
    .bind(&ids)
    .execute(&mut *tx)
    .await?;
    if !extract.jobs.is_empty() {
        replace_jobs(&mut tx, &extract.jobs).await?;
    }
    tx.commit().await?;
    Ok(true)
}

async fn replace_jobs(tx: &mut Transaction<'static, Postgres>, jobs: &[Job]) -> CoreResult<()> {
    sqlx::query("DELETE FROM registry_jobs")
        .execute(&mut **tx)
        .await?;
    sqlx::query(concat!(
        "INSERT INTO registry_jobs (title, topics, roots) \
         SELECT title, string_to_array(topics, '|'), ",
        roots!("title"),
        " FROM unnest($1::text[], $2::text[]) AS new (title, topics)"
    ))
    .bind(jobs.iter().map(|job| job.title.clone()).collect::<Vec<_>>())
    .bind(
        jobs.iter()
            .map(|job| job.topics.join("|"))
            .collect::<Vec<_>>(),
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Date des données du registre ; `None` tant que rien n'est enregistré.
pub async fn published_on(
    pool: &PgPool,
    source: CertificationSource,
) -> CoreResult<Option<NaiveDate>> {
    Ok(
        sqlx::query_scalar("SELECT published_on FROM certification_sources WHERE source = $1")
            .bind(source)
            .fetch_optional(pool)
            .await?,
    )
}

/// Prochaine visite au registre : tout de suite s'il n'a jamais été lu.
pub async fn next_check(pool: &PgPool) -> CoreResult<DateTime<Utc>> {
    let planned: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT next_check_at FROM certification_sources WHERE source = 'france_competences'",
    )
    .fetch_optional(pool)
    .await?;
    Ok(planned.unwrap_or(DateTime::UNIX_EPOCH))
}

/// Note la prochaine visite au registre.
pub async fn plan_check(pool: &PgPool, at: DateTime<Utc>) -> CoreResult<()> {
    sqlx::query(
        "UPDATE certification_sources SET next_check_at = $1 WHERE source = 'france_competences'",
    )
    .bind(at)
    .execute(pool)
    .await?;
    Ok(())
}

/// Nombre de certifications en cours de validité d'une source.
pub async fn count_valid(pool: &PgPool, source: CertificationSource) -> CoreResult<usize> {
    let count: i64 = sqlx::query_scalar(concat!(
        "SELECT count(*) FROM certifications c WHERE c.source = $1 AND ",
        is_active!()
    ))
    .bind(source)
    .fetch_one(pool)
    .await?;
    Ok(usize::try_from(count).unwrap_or(0))
}

/// Cherche dans le titre, l'organisme et les thèmes : chaque mot tapé doit
/// commencer un mot de la certification. Les plus répandues d'abord ; celles qui
/// sont sorties du registre viennent à la fin, pour qui les a obtenues.
pub async fn search(pool: &PgPool, q: &str) -> CoreResult<Page<Certification>> {
    // `search_text` met une espace devant chaque mot : « ` pi` » trouve « Pix »
    // et pas « copie ». Il ne contient ni `%` ni `_`.
    let words: Vec<String> = search_text(q)
        .split_whitespace()
        .map(|word| format!("% {word}%"))
        .collect();
    if words.is_empty() {
        return Ok(Page {
            items: Vec::new(),
            total: 0,
        });
    }
    let total = sqlx::query_scalar(
        "SELECT count(*) FROM certifications c WHERE c.search_text LIKE ALL ($1)",
    )
    .bind(&words)
    .fetch_one(pool)
    .await?;
    let items = sqlx::query_as::<_, Certification>(concat!(
        "SELECT ",
        certification_columns!(),
        " FROM certifications c WHERE c.search_text LIKE ALL ($1) ORDER BY ",
        is_active!(),
        " DESC, c.partners DESC, c.title, c.id LIMIT $2"
    ))
    .bind(&words)
    .bind(SEARCH_LIMIT)
    .fetch_all(pool)
    .await?;
    Ok(Page { items, total })
}

/// Certifications que l'on peut conseiller à une personne : valides assez
/// longtemps, et sans décision de sa part.
pub async fn candidates(pool: &PgPool, user_id: Uuid) -> CoreResult<Vec<Candidate>> {
    Ok(sqlx::query_as::<_, Candidate>(
        "SELECT id, title, issuer, topics, partners, roots FROM certifications c \
         WHERE c.active AND coalesce(c.valid_until >= CURRENT_DATE + $2, true) \
         AND NOT EXISTS (SELECT 1 FROM user_certifications u \
           WHERE u.user_id = $1 AND u.certification_id = c.id AND u.status <> 'suggested') \
         ORDER BY id",
    )
    .bind(user_id)
    .bind(MIN_DAYS_LEFT)
    .fetch_all(pool)
    .await?)
}

/// Racines françaises de chaque texte, dans le même ordre.
pub async fn roots(pool: &PgPool, texts: &[String]) -> CoreResult<Vec<Vec<String>>> {
    Ok(sqlx::query_scalar(concat!(
        "SELECT ",
        roots!("text"),
        " FROM unnest($1::text[]) WITH ORDINALITY AS wanted (text, position) ORDER BY position"
    ))
    .bind(texts)
    .fetch_all(pool)
    .await?)
}

/// Thèmes du registre pour un métier, les plus fréquents d'abord. Un métier ne
/// compte que s'il contient tous les mots cherchés : « Chef de projet digital »
/// ne doit rien à « Chef de cuisine ».
pub async fn job_topics(pool: &PgPool, job: &str) -> CoreResult<Vec<String>> {
    Ok(sqlx::query_scalar(concat!(
        "WITH wanted AS (SELECT ",
        roots!("$1"),
        " AS roots) SELECT topic FROM wanted, registry_jobs job, unnest(job.topics) AS topic \
         WHERE wanted.roots <> '{}' AND job.roots @> wanted.roots \
         GROUP BY topic ORDER BY count(*) DESC, topic LIMIT $2"
    ))
    .bind(job)
    .bind(MAX_JOB_TOPICS)
    .fetch_all(pool)
    .await?)
}
