//! Données personnelles (RGPD) : export complet du compte.
//!
//! L'export contient **toutes** les données de l'utilisateur (y compris ses
//! notes privées : ce sont ses données), mais **jamais** le hash du mot de
//! passe, la clé API personnelle (même chiffrée), les clés d'un téléphone ni celles d'un
//! agent.

use serde::Serialize;
use sqlx::PgPool;
use time::OffsetDateTime;

use crate::agents;
use crate::domain::AiProviderKind;
use crate::domain::agent::AgentExport;
use crate::domain::alert_settings::AlertSettingsExport;
use crate::domain::application::Application;
use crate::domain::application_message::ApplicationMessage;
use crate::domain::assistant::AssistantConversationDetail;
use crate::domain::certification::UserCertification;
use crate::domain::interview::{MockInterviewDetail, RealInterview};
use crate::domain::job_search::JobSearchExport;
use crate::domain::note::Note;
use crate::domain::notification::Notification;
use crate::domain::offer_comparison::OfferComparison;
use crate::domain::profile::Profile;
use crate::domain::saved_filter::SavedFilter;
use crate::domain::serde_ext::utc_seconds;
use crate::domain::skill::TrackedSkill;
use crate::domain::story::CareerStory;
use crate::domain::user::User;
use crate::error::CoreResult;
use crate::interview::engine;
use crate::job_search;
use crate::repo;

/// Contenu du fichier `hublot-export.json`.
#[derive(Debug, Serialize)]
pub struct AccountExport {
    pub format: &'static str,
    #[serde(serialize_with = "utc_seconds")]
    pub exported_at: OffsetDateTime,
    pub user: User,
    pub profile: Option<Profile>,
    pub ai_settings: ExportedAiSettings,
    pub applications: Vec<Application>,
    pub notes: Vec<Note>,
    pub career_stories: Vec<CareerStory>,
    pub real_interviews: Vec<RealInterview>,
    pub mock_interviews: Vec<MockInterviewDetail>,
    /// Conversations avec Hublot AI, l'assistant, avec tous leurs messages.
    pub assistant_conversations: Vec<AssistantConversationDetail>,
    /// Compétences dont la personne a choisi le statut, avec leur plan.
    pub tracked_skills: Vec<TrackedSkill>,
    /// Certifications conseillées, préparées, obtenues ou écartées.
    pub certifications: Vec<UserCertification>,
    pub saved_filters: Vec<SavedFilter>,
    pub offer_comparisons: Vec<OfferComparison>,
    pub application_messages: Vec<ApplicationMessage>,
    /// Recherches d'offres enregistrées, avec leurs offres et le texte de chacune.
    pub job_searches: Vec<JobSearchExport>,
    pub notifications: Vec<Notification>,
    /// Où la personne reçoit ses alertes : jamais l'adresse ni les clés d'un appareil.
    pub alert_settings: AlertSettingsExport,
    /// Agents reliés ou coupés, avec leurs visites et leurs mots : jamais leurs clés.
    pub agents: Vec<AgentExport>,
}

/// Réglages IA exportés : jamais la clé, même chiffrée.
#[derive(Debug, Serialize)]
pub struct ExportedAiSettings {
    pub provider: AiProviderKind,
    pub has_own_key: bool,
    pub auto_analysis: bool,
}

/// Rassemble toutes les données d'un utilisateur.
pub async fn export(pool: &PgPool, user: &User) -> CoreResult<AccountExport> {
    let ai = repo::ai_settings::get(pool, user.id).await?;
    let mut mock_interviews = Vec::new();
    for interview in repo::mock_interviews::list_all(pool, user.id).await? {
        mock_interviews.push(engine::detail(pool, user.id, interview.id).await?);
    }
    Ok(AccountExport {
        format: "hublot-export-v1",
        exported_at: OffsetDateTime::now_utc().truncate_to_second(),
        user: user.clone(),
        profile: repo::profiles::get(pool, user.id).await.ok(),
        ai_settings: ExportedAiSettings {
            provider: ai.provider,
            has_own_key: ai.sealed_key().is_some(),
            auto_analysis: ai.auto_analysis,
        },
        applications: repo::applications::list_all(pool, user.id).await?,
        notes: repo::notes::list_all(pool, user.id).await?,
        career_stories: repo::stories::list_recent(pool, user.id, i64::MAX).await?,
        real_interviews: repo::real_interviews::list_all(pool, user.id).await?,
        mock_interviews,
        assistant_conversations: repo::assistant::list_all(pool, user.id).await?,
        tracked_skills: repo::skills::list_tracked(pool, user.id).await?,
        certifications: repo::certifications::list(pool, user.id).await?,
        saved_filters: repo::saved_filters::list(pool, user.id).await?,
        offer_comparisons: repo::offer_comparisons::list_all(pool, user.id).await?,
        application_messages: repo::application_messages::list_all(pool, user.id).await?,
        job_searches: job_search::export(pool, user.id).await?,
        notifications: repo::notifications::list_all(pool, user.id).await?,
        alert_settings: AlertSettingsExport {
            email: repo::email_alerts::status(pool, user.id, OffsetDateTime::now_utc()).await?,
            devices: repo::push::list(pool, user.id).await?,
        },
        agents: agents::export(pool, user.id).await?,
    })
}
