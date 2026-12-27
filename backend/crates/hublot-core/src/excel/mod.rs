//! Fichier Excel à montrer à un conseiller (`GET /api/skills/export`) : les
//! compétences, ce qui les prouve, et où en est la recherche d'emploi.
//!
//! - `sheets` : ce que contient chaque feuille ;
//! - `table` : sa présentation, la même pour toutes ;
//! - `links` : les adresses web ;
//! - `labels` : les libellés français des énumérations.
//!
//! L'export complet ([`crate::account`]) est pour la personne : tout y est.
//! Celui-ci est fait pour être donné : ni ce qui vient d'une note privée, ni ce
//! que la personne a écarté n'y entre.

mod labels;
mod links;
mod sheets;
mod table;

use std::collections::HashMap;

use rust_xlsxwriter::XlsxError;
use sqlx::PgPool;
use time::{Date, OffsetDateTime};

use crate::domain::application::ApplicationRow;
use crate::domain::certification::UserCertification;
use crate::domain::skill::Skill;
use crate::domain::story::CareerStory;
use crate::domain::user::User;
use crate::error::{CoreError, CoreResult};
use crate::repo;

/// Données du fichier.
pub struct ExcelExport {
    owner: String,
    date: Date,
    skills: Vec<Skill>,
    /// Entreprises qui demandent chaque compétence, par clé.
    companies: HashMap<String, Vec<String>>,
    stories: Vec<CareerStory>,
    certifications: Vec<UserCertification>,
    applications: Vec<ApplicationRow>,
}

impl ExcelExport {
    /// Rassemble les données d'une personne.
    pub async fn load(pool: &PgPool, user: &User) -> CoreResult<Self> {
        Ok(Self {
            owner: user.display_name.clone(),
            date: OffsetDateTime::now_utc().date(),
            skills: repo::skills::list_to_share(pool, user.id).await?,
            companies: repo::skills::companies_asking(pool, user.id).await?,
            // Ce que l'IA peut lire peut aussi être donné : rien ne vient d'une
            // note privée.
            stories: repo::stories::list_recent_for_ai(pool, user.id, i64::MAX).await?,
            certifications: repo::certifications::list(pool, user.id).await?,
            applications: repo::applications::list_rows(pool, user.id).await?,
        })
    }

    /// Écrit le fichier, tout en mémoire : un calcul long, à mener hors de la
    /// boucle asynchrone.
    pub fn write(&self) -> CoreResult<Vec<u8>> {
        self.build()
            .map_err(|err| CoreError::Internal(format!("excel export: {err}")))
    }

    fn build(&self) -> Result<Vec<u8>, XlsxError> {
        let mut book = table::Book::new(&self.owner, self.date);
        sheets::skills(&mut book, &self.skills)?;
        sheets::skills_to_learn(&mut book, &self.skills, &self.companies)?;
        sheets::stories(&mut book, &self.stories)?;
        sheets::certifications(&mut book, &self.certifications)?;
        sheets::applications(&mut book, &self.applications)?;
        book.finish()
    }
}
