//! Hublot AI, l'assistant de la colonne de droite : de la question de la
//! personne à la réponse enregistrée dans l'historique.
//!
//! Déroulé d'un message (`POST /api/assistant/messages`) :
//! 1. [`prepare`] vérifie la conversation, construit le contexte de la page
//!    ouverte et choisit le fournisseur **avant** d'écrire quoi que ce soit
//!    (pas de clé Gemini → `409 AI_NOT_CONFIGURED`, rien n'est enregistré) ;
//!    puis enregistre la question ;
//! 2. [`answer`] fait répondre l'IA en flux, passe chaque phrase au filet de
//!    sécurité ([`crate::ai::reply_guard`] : pas de lien, pas de demande de
//!    secret) et enregistre la réponse filtrée. En cas
//!    d'échec, la question est retirée (et la conversation, si elle venait
//!    d'être créée) : la personne peut renvoyer son message sans doublon.
//!
//! Le contexte suit les mêmes règles que les autres actions IA : les notes
//! privées n'y figurent jamais, et toutes les données de la personne sont
//! placées dans le bloc non fiable `<<<USER_DATA>>>`.

use std::fmt::Write;
use std::sync::Arc;

use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::ai::context::{self, wrap_untrusted};
use crate::ai::offer_comparison;
use crate::ai::reply_guard::ReplyGuard;
use crate::ai::service::AiService;
use crate::ai::{AiError, AiProvider, AssistantRequest, AssistantTurn, DeltaSender, prompts};
use crate::domain::application::Application;
use crate::domain::assistant::{
    AssistantAsk, AssistantConversation, AssistantMessage, conversation_title,
};
use crate::domain::interview::MockInterviewDetail;
use crate::domain::job_search::{JobOffer, JobSearchDetail};
use crate::domain::offer_comparison::OfferPair;
use crate::domain::skill::Skill;
use crate::domain::user::User;
use crate::domain::{ApplicationStatus, AssistantPage, AssistantRole, Language, SkillStatus};
use crate::error::{CoreError, CoreResult};
use crate::interview::engine;
use crate::job_search;
use crate::repo;

/// Nombre de messages récents envoyés à l'IA comme mémoire de la conversation.
pub const HISTORY_LIMIT: i64 = 20;
/// Nombre maximal de candidatures résumées pour le tableau de bord.
const PIPELINE_LIMIT: usize = 40;
/// Nombre maximal de compétences citées : en cours, puis à développer.
const SKILLS_LIMIT: usize = 10;
/// Nombre maximal d'offres citées, dans l'ordre de la page. Plusieurs recherches se le
/// partagent, avec un minimum pour chacune.
const OFFERS_LIMIT: usize = 30;
const OFFERS_PER_SEARCH: usize = 5;

/// Message enregistré, prêt à recevoir sa réponse.
pub struct PreparedTurn {
    pub conversation: AssistantConversation,
    pub user_message: AssistantMessage,
    user_id: Uuid,
    created_conversation: bool,
    page: AssistantPage,
    display_name: String,
    system: String,
    history: Vec<AssistantTurn>,
    provider: Arc<dyn AiProvider>,
}

/// Étape 1 : vérifie, construit le contexte, choisit le fournisseur, puis
/// enregistre la question.
pub async fn prepare(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    ask: AssistantAsk,
) -> CoreResult<PreparedTurn> {
    let existing = match ask.conversation_id {
        Some(id) => Some(repo::assistant::get(pool, user.id, id).await?),
        None => None,
    };
    let system = system_prompt(pool, user, &ask).await?;
    repo::storage::ensure_room(pool, user.id).await?;
    let handle = ai.acquire(pool, user.id).await?;

    let (conversation, created_conversation) = match existing {
        Some(conversation) => (conversation, false),
        None => {
            let title = conversation_title(&ask.text);
            (repo::assistant::create(pool, user.id, &title).await?, true)
        }
    };
    let user_message = repo::assistant::add_message(
        pool,
        conversation.id,
        AssistantRole::User,
        &ask.text,
        Some(ask.page),
    )
    .await?;
    let history = history(pool, conversation.id).await?;
    Ok(PreparedTurn {
        conversation,
        user_message,
        user_id: user.id,
        created_conversation,
        page: ask.page,
        display_name: user.display_name.clone(),
        system,
        history,
        provider: handle.provider,
    })
}

/// Étape 2 : fait répondre l'IA (chaque morceau part dans `deltas`) et
/// enregistre la réponse.
pub async fn answer(
    pool: &PgPool,
    turn: PreparedTurn,
    deltas: &DeltaSender,
) -> CoreResult<AssistantMessage> {
    let request = AssistantRequest {
        system: &turn.system,
        page: turn.page,
        display_name: &turn.display_name,
        history: &turn.history,
    };
    // Les morceaux de l'IA passent par le filet de sécurité avant de partir
    // à l'écran ; c'est le texte filtré qui est enregistré.
    let (raw, mut pieces) = tokio::sync::mpsc::unbounded_channel::<String>();
    let produce = async {
        let raw = raw;
        turn.provider.assistant_reply(&request, &raw).await
    };
    let guard = async {
        let mut guard = ReplyGuard::default();
        while let Some(piece) = pieces.recv().await {
            send_piece(deltas, guard.push(&piece));
        }
        send_piece(deltas, guard.finish());
        guard
    };
    let (result, guard) = tokio::join!(produce, guard);
    let reply = match result {
        Ok(_) if !guard.text().trim().is_empty() => guard.text().to_owned(),
        Ok(_) => {
            let err = AiError::Provider("empty assistant answer".to_owned());
            return Err(forget_question(pool, &turn, err).await);
        }
        Err(err) => return Err(forget_question(pool, &turn, err).await),
    };
    repo::assistant::add_message(
        pool,
        turn.conversation.id,
        AssistantRole::Assistant,
        reply.trim(),
        None,
    )
    .await
}

/// Envoie un morceau filtré à l'écran (rien si la phrase n'est pas finie).
fn send_piece(deltas: &DeltaSender, piece: String) {
    if !piece.is_empty() {
        let _ = deltas.send(piece);
    }
}

/// Retire la question restée sans réponse (et la conversation si elle
/// venait d'être créée), puis renvoie l'erreur de l'IA.
async fn forget_question(pool: &PgPool, turn: &PreparedTurn, err: AiError) -> CoreError {
    let outcome = if turn.created_conversation {
        repo::assistant::delete(pool, turn.user_id, turn.conversation.id).await
    } else {
        repo::assistant::delete_message(pool, turn.user_message.id).await
    };
    // Un échec du nettoyage ne doit pas masquer l'erreur de l'IA.
    if let Err(cleanup) = outcome {
        tracing::warn!(error = %cleanup, "unanswered assistant question kept");
    }
    CoreError::from(err)
}

/// Mémoire de la conversation, commençant par un message de la personne.
async fn history(pool: &PgPool, conversation_id: Uuid) -> CoreResult<Vec<AssistantTurn>> {
    let messages = repo::assistant::recent_messages(pool, conversation_id, HISTORY_LIMIT).await?;
    Ok(messages
        .into_iter()
        .skip_while(|message| message.role == AssistantRole::Assistant)
        .map(|message| AssistantTurn {
            role: message.role,
            text: message.content,
        })
        .collect())
}

/// Prompt système : consignes, page ouverte, puis données de la personne
/// dans le bloc non fiable.
async fn system_prompt(pool: &PgPool, user: &User, ask: &AssistantAsk) -> CoreResult<String> {
    let page = ask.page;
    let application_id = match (page, ask.page_id) {
        (AssistantPage::Application, Some(id))
            if repo::applications::exists(pool, user.id, id).await? =>
        {
            Some(id)
        }
        _ => None,
    };
    // Mêmes sources qu'une simulation : entretiens réels de la candidature,
    // axes d'amélioration récents et, sur le journal de bord, ses dernières
    // notes partagées.
    let on_journal = page == AssistantPage::Journal;
    let sources = context::load_interview_sources(
        pool,
        user.id,
        &user.display_name,
        application_id,
        on_journal,
    )
    .await?;
    let mut data = sources.render(Language::Fr);
    let skills = repo::skills::overview(pool, user.id).await?.items;
    render_skills(&mut data, &skills);

    match (page, ask.page_id) {
        (AssistantPage::Dashboard | AssistantPage::Applications, _) => {
            let applications = repo::applications::list_all(pool, user.id).await?;
            render_pipeline(&mut data, &applications);
        }
        (AssistantPage::Offers, _) => {
            render_offers(&mut data, &job_search::details(pool, user.id).await?);
        }
        (AssistantPage::InterviewResults, Some(id)) => {
            // Une simulation d'un autre compte, ou supprimée, est ignorée.
            if let Ok(detail) = engine::detail(pool, user.id, id).await {
                render_interview(&mut data, &detail);
            }
        }
        (AssistantPage::Comparison, first) => {
            // Une paire incomplète ou inconnue est ignorée, comme les autres pages.
            if let Ok(pair) = OfferPair::new(["id", "second_id"], [first, ask.second_id]) {
                let profile = sources.profile.as_ref();
                data.push_str(
                    &offer_comparison::describe_pair(pool, user.id, pair, profile).await?,
                );
            }
        }
        _ => {}
    }

    let today = OffsetDateTime::now_utc().date().to_string();
    let label = page_label(page, application_id.is_some());
    Ok(format!(
        "{}\n\n{}",
        prompts::assistant(label, &today),
        wrap_untrusted(&data)
    ))
}

/// Libellé de la page ouverte (texte fixe, jamais une donnée de la personne).
fn page_label(page: AssistantPage, has_application: bool) -> &'static str {
    match page {
        AssistantPage::Dashboard => "le tableau de bord",
        AssistantPage::Offers => "la recherche d'offres d'emploi",
        AssistantPage::Applications => "la liste des candidatures",
        AssistantPage::Application if has_application => {
            "la fiche d'une candidature (la « Candidature visée » des données)"
        }
        AssistantPage::Application => "la fiche d'une candidature",
        AssistantPage::Comparison => {
            "la comparaison de deux annonces (les « Annonce comparée » des données)"
        }
        AssistantPage::Journal => "le journal de bord",
        AssistantPage::Memory => "la mémoire de carrière",
        AssistantPage::Skills => "le suivi des compétences",
        AssistantPage::Interviews => "les simulations d'entretien",
        AssistantPage::InterviewResults => "les résultats d'une simulation d'entretien",
        AssistantPage::Settings => "les paramètres",
        AssistantPage::Other => "une page de Hublot",
    }
}

fn status_label(status: ApplicationStatus) -> &'static str {
    match status {
        ApplicationStatus::Wishlist => "à envoyer",
        ApplicationStatus::Applied => "envoyée",
        ApplicationStatus::Interview => "en entretien",
        ApplicationStatus::Offer => "offre reçue",
        ApplicationStatus::Rejected => "refusée",
        ApplicationStatus::Accepted => "acceptée",
    }
}

/// Résumé des candidatures, les plus récemment modifiées d'abord.
fn render_pipeline(out: &mut String, applications: &[Application]) {
    let _ = writeln!(out, "\n## Candidatures ({})", applications.len());
    if applications.is_empty() {
        let _ = writeln!(out, "- Aucune candidature pour l'instant.");
        return;
    }
    let mut sorted: Vec<&Application> = applications.iter().collect();
    sorted.sort_by_key(|application| std::cmp::Reverse(application.updated_at));
    for application in sorted.into_iter().take(PIPELINE_LIMIT) {
        let _ = write!(
            out,
            "- {} : {} ({})",
            application.company,
            application.job_title,
            status_label(application.status)
        );
        if let Some(applied_at) = application.applied_at {
            let _ = write!(out, ", envoyée le {applied_at}");
        }
        if let Some(follow_up_at) = application.follow_up_at {
            let _ = write!(out, ", relance prévue le {follow_up_at}");
        }
        let _ = writeln!(out);
    }
}

/// Offres trouvées par chaque recherche, sans leur texte : de quoi conseiller
/// lesquelles lire.
fn render_offers(out: &mut String, searches: &[JobSearchDetail]) {
    if searches.is_empty() {
        let _ = writeln!(
            out,
            "\n## Offres d'emploi\n- Aucune recherche pour l'instant."
        );
        return;
    }
    let limit = (OFFERS_LIMIT / searches.len()).max(OFFERS_PER_SEARCH);
    for JobSearchDetail { search, offers } in searches {
        let place = search.criteria.place.as_deref();
        let _ = writeln!(
            out,
            "\n## Offres d'emploi trouvées pour « {} », {} ({})",
            search.criteria.query,
            place.unwrap_or("toute la France"),
            offers.len()
        );
        for offer in offers.iter().take(limit) {
            render_offer(out, offer);
        }
    }
}

fn render_offer(out: &mut String, offer: &JobOffer) {
    let _ = write!(out, "- {} : {}", offer.company, offer.title);
    let known = [&offer.location, &offer.salary];
    for detail in known.into_iter().flatten() {
        let _ = write!(out, ", {detail}");
    }
    if let Some(contract) = offer.contract_type {
        let _ = write!(out, ", {}", context::contract_label(contract, Language::Fr));
    }
    if let Some(posted_on) = offer.posted_on {
        let _ = write!(out, ", publiée le {posted_on}");
    }
    if !offer.skills.is_empty() {
        let _ = write!(out, ", cite dans le profil : {}", offer.skills.join(", "));
    }
    if offer.application_id.is_some() {
        let _ = write!(out, ", déjà dans les candidatures");
    }
    let _ = writeln!(out);
}

/// Suivi des compétences : celles en cours avec leur plan, puis les plus
/// demandées parmi celles à développer. Les acquises sont déjà dans le profil.
fn render_skills(out: &mut String, skills: &[Skill]) {
    let with = |status: SkillStatus| {
        skills
            .iter()
            .filter(move |skill| skill.status == status)
            .take(SKILLS_LIMIT)
    };
    let mut chosen = with(SkillStatus::Learning)
        .chain(with(SkillStatus::ToLearn))
        .peekable();
    if chosen.peek().is_none() {
        return;
    }
    let _ = writeln!(
        out,
        "\n## Compétences à développer (les plus demandées d'abord)"
    );
    for skill in chosen {
        let status = if skill.status == SkillStatus::Learning {
            "en cours d'apprentissage"
        } else {
            "à développer"
        };
        let _ = write!(out, "- {} : {status}", skill.name);
        if skill.offers.total > 0 {
            let _ = write!(
                out,
                ", annonces qui la demandent : {}, dont {} qui l'exigent",
                skill.offers.total, skill.offers.required
            );
        }
        if let Some(practice) = &skill.practice {
            let _ = write!(
                out,
                ", dernière note en simulation : {}/100",
                practice.last_score
            );
        }
        let _ = writeln!(out);
        for step in skill.plan.iter().flat_map(|plan| &plan.steps) {
            let state = if step.done { "faite" } else { "à faire" };
            let _ = writeln!(out, "  - Étape {state} : {}", step.title);
        }
    }
}

/// Résultats d'une simulation : score, points forts et axes de travail.
fn render_interview(out: &mut String, detail: &MockInterviewDetail) {
    let _ = writeln!(out, "\n## Simulation d'entretien ouverte");
    let _ = writeln!(
        out,
        "- Type : {}, {} questions",
        detail.interview.kind, detail.interview.question_count
    );
    let Some(evaluation) = &detail.evaluation else {
        let _ = writeln!(out, "- Pas encore évaluée.");
        return;
    };
    let _ = writeln!(out, "- Score global : {}/100", evaluation.overall_score);
    let _ = writeln!(out, "- Verdict : {}", evaluation.verdict);
    for strength in &evaluation.strengths {
        let _ = writeln!(out, "- Point fort : {strength}");
    }
    for improvement in &evaluation.improvements {
        let _ = writeln!(out, "- À travailler : {improvement}");
    }
    for skill in &evaluation.skills {
        let _ = writeln!(
            out,
            "- Compétence travaillée, {} : {}/100. {}",
            skill.name, skill.score, skill.comment
        );
    }
    for question in &evaluation.per_question {
        let _ = writeln!(
            out,
            "- Question {} ({}/100) : {} Retour : {}",
            question.index, question.score, question.question, question.feedback
        );
    }
}
