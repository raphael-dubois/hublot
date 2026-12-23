//! Déroulé d'une simulation orale, tour par tour.
//!
//! 1. **Création** ([`start`]) : personnage choisi selon le type, tour visé
//!    calculé à partir des entretiens réels de la candidature, question 0
//!    générée avec le contexte personnalisé, puis synthèse vocale.
//! 2. **Réponse** ([`answer`]) : audio WAV vérifié (sinon `415`) ou texte ;
//!    **un seul appel** à l'IA transcrit la réponse et produit la question
//!    suivante (relance possible, mais `question_count` est respecté). On
//!    stocke la transcription, **jamais l'audio**. Si la synthèse vocale
//!    échoue, `question_audio` vaut `null` (pas d'erreur).
//! 3. **Fin** ([`finish`]) : évaluation selon la grille fixe ; le backend
//!    calcule lui-même le score global et le verdict. Sans aucune réponse, la
//!    simulation est `abandoned` et il n'y a pas d'évaluation.
//!
//! Comme pour les autres actions IA, tout ce qui peut échouer sans coût
//! (404, 409, 415, 422) est vérifié **avant** d'appeler Google.
//!
//! **Délais** : chaque appel à l'IA est borné ([`QUESTION_DEADLINE`],
//! [`SPEECH_DEADLINE`], [`EVALUATION_DEADLINE`]) pour que la requête HTTP
//! réponde avant la coupure à 100 s du proxy Cloudflare. Une synthèse vocale
//! trop lente cède la place à la voix du navigateur ; une question ou une
//! évaluation trop lente devient `AI_PROVIDER_ERROR`.

use std::future::Future;
use std::time::{Duration, Instant};

use sqlx::PgPool;
use uuid::Uuid;

use crate::ai::context::{self, ContextSources};
use crate::ai::service::AiService;
use crate::ai::{
    AiError, AiProvider, CandidateAnswer, EvaluationDraft, EvaluationRequest, Exchange,
    InterviewSetup, InterviewTurnRequest, mock,
};
use crate::domain::interview::{
    AnswerOutcome, CriterionAverage, CriterionScore, Evaluation, FinishedInterview, Interviewer,
    MockInterview, MockInterviewDetail, NewMockInterview, Progress, QuestionAudio,
    QuestionFeedback, StartedInterview, Turn,
};
use crate::domain::user::User;
use crate::domain::{AnswerMode, CriterionKey, Language, MockKind, MockStatus};
use crate::error::{CoreError, CoreResult};
use crate::interview::{personas, scoring, wav};
use crate::messages::{field as msg, interview as fallback};
use crate::repo;
use crate::repo::mock_interviews::{NewMock, RecordedAnswer};

/// Longueur maximale d'une réponse écrite (caractères).
pub const MAX_TEXT_ANSWER_CHARS: usize = 10_000;

/// Délai pour obtenir la question suivante (transcription comprise).
pub const QUESTION_DEADLINE: Duration = Duration::from_secs(60);
/// Délai de la synthèse vocale d'une question, au-delà : voix du navigateur.
/// Question + voix restent sous les 100 s du proxy Cloudflare.
pub const SPEECH_DEADLINE: Duration = Duration::from_secs(20);
/// Délai de l'évaluation finale (seul appel IA de `finish`).
pub const EVALUATION_DEADLINE: Duration = Duration::from_secs(85);

/// Contenu d'une réponse : fichier WAV (oral) ou texte (secours clavier).
#[derive(Debug, Clone)]
pub enum AnswerContent {
    Audio(Vec<u8>),
    Text(String),
}

/// Réponse envoyée par `POST /api/mock-interviews/{id}/answer`.
#[derive(Debug, Clone)]
pub struct AnswerSubmission {
    /// Index de la question à laquelle on répond (= `current_index`).
    pub index: i32,
    pub content: AnswerContent,
    pub duration_ms: Option<i32>,
}

/// `POST /api/mock-interviews` : crée la simulation et pose la question 0.
pub async fn start(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    input: NewMockInterview,
) -> CoreResult<StartedInterview> {
    let settings = input.validate()?;
    if let Some(application_id) = settings.application_id
        && !repo::applications::exists(pool, user.id, application_id).await?
    {
        return Err(CoreError::field(
            "application_id",
            msg::APPLICATION_NOT_FOUND,
        ));
    }
    repo::storage::ensure_room(pool, user.id).await?;
    let language = match settings.language {
        Some(language) => language,
        None => repo::profiles::get(pool, user.id)
            .await
            .map_or(Language::Fr, |profile| profile.interview_language),
    };
    // Tour visé : 1, ou dernier tour réel de la même candidature + 1.
    let target_round = match settings.application_id {
        Some(application_id) => repo::real_interviews::max_round(pool, user.id, application_id)
            .await?
            .map_or(1, |round| round + 1),
        None => 1,
    };
    let interviewer = personas::interviewer(settings.kind, language);
    let sources = interview_sources(pool, user, settings.kind, settings.application_id).await?;
    let context = sources.render_untrusted(language);
    let setup = InterviewSetup {
        kind: settings.kind,
        difficulty: settings.difficulty,
        language,
        question_count: settings.question_count,
        target_round,
        interviewer: &interviewer,
        candidate_name: &user.display_name,
    };

    let started = Instant::now();
    let handle = ai.acquire(pool, user.id).await?;
    let request = InterviewTurnRequest {
        setup: setup.clone(),
        context: &context,
        history: &[],
        current_question: None,
        answer: None,
        next_index: 0,
        wants_next_question: true,
    };
    let result = within(
        QUESTION_DEADLINE,
        "first_question",
        handle.provider.interview_next(&request),
    )
    .await;
    let reply = handle.settle(result)?;
    let question = non_empty(reply.next_question)
        .unwrap_or_else(|| mock::fallback_question(settings.kind, language, 1));
    let audio = speak(handle.provider.as_ref(), &question, settings.kind, language).await;

    let mut tx = pool.begin().await?;
    let interview = repo::mock_interviews::create(
        &mut *tx,
        user.id,
        &NewMock {
            application_id: settings.application_id,
            kind: settings.kind,
            difficulty: settings.difficulty,
            question_count: settings.question_count,
            language,
            target_round,
            interviewer: &interviewer,
        },
    )
    .await?;
    let mut turn = repo::mock_interviews::insert_turn(&mut *tx, interview.id, 0, &question).await?;
    tx.commit().await?;

    turn.question_audio = audio;
    tracing::info!(
        interview_id = %interview.id,
        kind = %settings.kind,
        elapsed_ms = started.elapsed().as_millis(),
        "mock interview started"
    );
    Ok(StartedInterview { interview, turn })
}

/// `POST /api/mock-interviews/{id}/answer` : enregistre la réponse et pose
/// la question suivante (ou signale que c'était la dernière).
pub async fn answer(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    interview_id: Uuid,
    submission: AnswerSubmission,
) -> CoreResult<AnswerOutcome> {
    let interview = repo::mock_interviews::get(pool, user.id, interview_id).await?;
    if interview.status != MockStatus::InProgress {
        return Err(CoreError::InterviewFinished);
    }
    if submission.index != interview.current_index {
        return Err(CoreError::field("index", msg::WRONG_QUESTION_INDEX));
    }
    let (mode, duration_ms) = match &submission.content {
        AnswerContent::Audio(bytes) => {
            let info = wav::validate_answer_audio(bytes)?;
            let measured = i32::try_from(info.duration_ms()).unwrap_or(i32::MAX);
            (AnswerMode::Voice, submission.duration_ms.or(Some(measured)))
        }
        AnswerContent::Text(text) => {
            let length = text.trim().chars().count();
            if length == 0 {
                return Err(CoreError::field("text", msg::ANSWER_REQUIRED));
            }
            if length > MAX_TEXT_ANSWER_CHARS {
                return Err(CoreError::field("text", msg::TEXT_TOO_LONG));
            }
            (AnswerMode::Text, submission.duration_ms)
        }
    };
    if duration_ms.is_some_and(|ms| ms < 0) {
        return Err(CoreError::field("duration_ms", msg::INVALID_VALUE));
    }

    let turns = repo::mock_interviews::turns(pool, interview.id).await?;
    let current = turns
        .iter()
        .find(|turn| turn.index == submission.index)
        .ok_or_else(|| CoreError::Internal("current turn is missing".to_owned()))?;
    let history = exchanges(turns.iter().filter(|turn| turn.index < submission.index));
    let is_last = submission.index + 1 >= interview.question_count;

    let sources = interview_sources(pool, user, interview.kind, interview.application_id).await?;
    let context = sources.render_untrusted(interview.language);
    let setup = setup_for(&interview, &user.display_name);

    let handle = ai.acquire(pool, user.id).await?;
    let candidate_answer = match &submission.content {
        AnswerContent::Audio(bytes) => CandidateAnswer::Audio(bytes),
        AnswerContent::Text(text) => CandidateAnswer::Text(text.trim()),
    };
    let request = InterviewTurnRequest {
        setup,
        context: &context,
        history: &history,
        current_question: Some(&current.question_text),
        answer: Some(candidate_answer),
        next_index: submission.index + 1,
        wants_next_question: !is_last,
    };
    let result = within(
        QUESTION_DEADLINE,
        "next_question",
        handle.provider.interview_next(&request),
    )
    .await;
    let reply = handle.settle(result)?;

    let transcript = match &submission.content {
        AnswerContent::Text(text) => text.trim().to_owned(),
        AnswerContent::Audio(_) => non_empty(reply.transcript)
            .unwrap_or_else(|| fallback::TRANSCRIPT_UNAVAILABLE.to_owned()),
    };
    let next_question = (!is_last).then(|| {
        non_empty(reply.next_question.clone()).unwrap_or_else(|| {
            mock::fallback_question(interview.kind, interview.language, submission.index + 1)
        })
    });
    let next_audio = match &next_question {
        Some(question) => {
            speak(
                handle.provider.as_ref(),
                question,
                interview.kind,
                interview.language,
            )
            .await
        }
        None => None,
    };
    let interviewer_note = non_empty(reply.interviewer_note);

    let mut tx = pool.begin().await?;
    let answered_turn = repo::mock_interviews::record_answer(
        &mut *tx,
        interview.id,
        submission.index,
        &RecordedAnswer {
            transcript: &transcript,
            mode,
            duration_ms,
            interviewer_note: interviewer_note.as_deref(),
        },
    )
    .await?
    .ok_or_else(|| CoreError::field("index", msg::WRONG_QUESTION_INDEX))?;
    if !repo::mock_interviews::advance(&mut *tx, user.id, interview.id, submission.index).await? {
        return Err(CoreError::field("index", msg::WRONG_QUESTION_INDEX));
    }
    let next_turn = match next_question {
        Some(question) => {
            let mut turn = repo::mock_interviews::insert_turn(
                &mut *tx,
                interview.id,
                submission.index + 1,
                &question,
            )
            .await?;
            turn.question_audio = next_audio;
            Some(turn)
        }
        None => None,
    };
    tx.commit().await?;

    Ok(AnswerOutcome {
        answered_turn,
        next_turn,
        is_last,
    })
}

/// `POST /api/mock-interviews/{id}/finish` : évalue la simulation (au moins
/// une réponse) ou l'abandonne (aucune réponse, pas d'évaluation).
pub async fn finish(
    pool: &PgPool,
    ai: &AiService,
    user: &User,
    interview_id: Uuid,
) -> CoreResult<FinishedInterview> {
    let interview = repo::mock_interviews::get(pool, user.id, interview_id).await?;
    if interview.status != MockStatus::InProgress {
        return Err(CoreError::InterviewFinished);
    }
    let turns = repo::mock_interviews::turns(pool, interview.id).await?;
    let answered: Vec<&Turn> = turns
        .iter()
        .filter(|turn| turn.answer_transcript.is_some())
        .collect();

    if answered.is_empty() {
        let interview = repo::mock_interviews::abandon(pool, user.id, interview.id).await?;
        return Ok(FinishedInterview {
            interview,
            evaluation: None,
        });
    }

    let history = exchanges(answered.iter().copied());
    let sources = interview_sources(pool, user, interview.kind, interview.application_id).await?;
    let context = sources.render_untrusted(interview.language);
    let criteria = scoring::criteria_for(interview.kind);

    let handle = ai.acquire(pool, user.id).await?;
    let request = EvaluationRequest {
        setup: setup_for(&interview, &user.display_name),
        context: &context,
        exchanges: &history,
        criteria,
    };
    let result = within(
        EVALUATION_DEADLINE,
        "evaluation",
        handle.provider.evaluate_interview(&request),
    )
    .await;
    let draft = handle.settle(result)?;
    let evaluation = build_evaluation(interview.kind, draft, &answered);

    let mut tx = pool.begin().await?;
    repo::mock_interviews::delete_unanswered_turns(&mut *tx, interview.id).await?;
    let interview =
        repo::mock_interviews::complete(&mut *tx, user.id, interview.id, &evaluation).await?;
    tx.commit().await?;

    tracing::info!(
        interview_id = %interview.id,
        score = evaluation.overall_score,
        "mock interview completed"
    );
    Ok(FinishedInterview {
        interview,
        evaluation: Some(evaluation),
    })
}

/// `GET /api/mock-interviews/{id}` : simulation, tours et évaluation.
pub async fn detail(pool: &PgPool, user_id: Uuid, id: Uuid) -> CoreResult<MockInterviewDetail> {
    let interview = repo::mock_interviews::get(pool, user_id, id).await?;
    let turns = repo::mock_interviews::turns(pool, interview.id).await?;
    let evaluation = repo::mock_interviews::evaluation(pool, user_id, id).await?;
    Ok(MockInterviewDetail {
        interview,
        turns,
        evaluation,
    })
}

/// `GET /api/stats/progress` : courbe des scores, moyennes par critère, tendance.
pub async fn progress(pool: &PgPool, user_id: Uuid) -> CoreResult<Progress> {
    let interviews = repo::mock_interviews::completed_points(pool, user_id).await?;
    let averages = repo::mock_interviews::criteria_averages(pool, user_id).await?;
    let criteria_averages = CriterionKey::ALL
        .iter()
        .filter_map(|key| {
            averages
                .iter()
                .find(|(found, _)| found == key)
                .map(|(_, average)| CriterionAverage {
                    key: *key,
                    label: scoring::criterion_label(*key).to_owned(),
                    average: average.round() as i32,
                })
        })
        .collect();
    let scores: Vec<i32> = interviews.iter().map(|point| point.overall_score).collect();
    Ok(Progress {
        trend: trend(&scores),
        interviews,
        criteria_averages,
    })
}

/// Tendance : moyenne des 3 derniers scores moins celle des (au plus) 3
/// précédents ; `None` s'il y a moins de 4 simulations terminées.
pub fn trend(scores: &[i32]) -> Option<i32> {
    if scores.len() < 4 {
        return None;
    }
    let mean = |values: &[i32]| f64::from(values.iter().sum::<i32>()) / values.len() as f64;
    let split = scores.len() - 3;
    let previous = &scores[split.saturating_sub(3)..split];
    Some((mean(&scores[split..]) - mean(previous)).round() as i32)
}

/// Assemble l'évaluation finale : grille fixe du type, notes bornées, score
/// global et verdict calculés ici (jamais recopiés de l'IA).
pub fn build_evaluation(kind: MockKind, draft: EvaluationDraft, answered: &[&Turn]) -> Evaluation {
    // Un critère ou une question que l'IA n'a pas notés reçoivent une note
    // neutre, jamais la moyenne des autres : une réponse piégée qui ne ferait
    // noter qu'un critère à 100 ne gonfle pas le score global.
    let estimate = scoring::NOT_EVALUATED_SCORE;
    let criteria: Vec<CriterionScore> = scoring::criteria_for(kind)
        .iter()
        .map(|key| match draft.criteria.iter().find(|c| c.key == *key) {
            Some(c) => CriterionScore {
                key: *key,
                label: scoring::criterion_label(*key).to_owned(),
                score: c.score.clamp(0, 100),
                comment: c.comment.trim().to_owned(),
            },
            None => CriterionScore {
                key: *key,
                label: scoring::criterion_label(*key).to_owned(),
                score: estimate,
                comment: fallback::CRITERION_NOT_EVALUATED.to_owned(),
            },
        })
        .collect();
    let per_question = answered
        .iter()
        .map(
            |turn| match draft.per_question.iter().find(|q| q.index == turn.index) {
                Some(q) => QuestionFeedback {
                    index: turn.index,
                    question: turn.question_text.clone(),
                    answer_summary: q.answer_summary.trim().to_owned(),
                    score: q.score.clamp(0, 100),
                    feedback: q.feedback.trim().to_owned(),
                    better_answer: q.better_answer.trim().to_owned(),
                },
                None => QuestionFeedback {
                    index: turn.index,
                    question: turn.question_text.clone(),
                    answer_summary: String::new(),
                    score: estimate,
                    feedback: fallback::QUESTION_NOT_EVALUATED.to_owned(),
                    better_answer: String::new(),
                },
            },
        )
        .collect();
    let overall_score = scoring::overall_score(&criteria);
    Evaluation {
        overall_score,
        verdict: scoring::verdict(overall_score).to_owned(),
        criteria,
        per_question,
        strengths: clean(draft.strengths),
        improvements: clean(draft.improvements),
        next_steps: clean(draft.next_steps),
    }
}

/// Sources du contexte d'une simulation.
async fn interview_sources(
    pool: &PgPool,
    user: &User,
    kind: MockKind,
    application_id: Option<Uuid>,
) -> CoreResult<ContextSources> {
    context::load_interview_sources(
        pool,
        user.id,
        &user.display_name,
        application_id,
        personas::is_employee_kind(kind),
    )
    .await
}

/// Paramètres fixes d'une simulation existante, pour l'IA.
fn setup_for<'a>(interview: &'a MockInterview, candidate_name: &'a str) -> InterviewSetup<'a> {
    let interviewer: &'a Interviewer = &interview.interviewer;
    InterviewSetup {
        kind: interview.kind,
        difficulty: interview.difficulty,
        language: interview.language,
        question_count: interview.question_count,
        target_round: interview.target_round,
        interviewer,
        candidate_name,
    }
}

/// Échanges terminés (question + transcription) à partir des tours.
fn exchanges<'a>(turns: impl Iterator<Item = &'a Turn>) -> Vec<Exchange<'a>> {
    turns
        .filter_map(|turn| {
            Some(Exchange {
                index: turn.index,
                question: &turn.question_text,
                answer: turn.answer_transcript.as_deref()?,
            })
        })
        .collect()
}

/// Synthèse vocale d'une question ; tout échec donne `None` (voix du navigateur).
async fn speak(
    provider: &dyn AiProvider,
    text: &str,
    kind: MockKind,
    language: Language,
) -> Option<QuestionAudio> {
    let speech = provider.synthesize_speech(text, personas::persona(kind).voice, language);
    match within(SPEECH_DEADLINE, "speech", speech).await {
        Ok(Some(wav)) => Some(QuestionAudio::wav(&wav)),
        Ok(None) => None,
        Err(err) => {
            tracing::warn!(error = %err, "speech synthesis failed, the browser voice will be used");
            None
        }
    }
}

/// Exécute un appel à l'IA dans un délai donné et journalise sa durée.
/// Au-delà du délai, l'appel est abandonné (la requête HTTP sortante est
/// annulée) et devient une erreur du fournisseur.
async fn within<T>(
    deadline: Duration,
    step: &'static str,
    call: impl Future<Output = Result<T, AiError>>,
) -> Result<T, AiError> {
    let started = Instant::now();
    let result = tokio::time::timeout(deadline, call)
        .await
        .unwrap_or_else(|_| {
            Err(AiError::Provider(format!(
                "{step} timed out after {}s",
                deadline.as_secs()
            )))
        });
    tracing::info!(
        step,
        elapsed_ms = started.elapsed().as_millis(),
        ok = result.is_ok(),
        "ai call finished"
    );
    result
}

fn non_empty(value: String) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_owned())
}

fn clean(items: Vec<String>) -> Vec<String> {
    items
        .into_iter()
        .map(|item| item.trim().to_owned())
        .filter(|item| !item.is_empty())
        .take(6)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::{CriterionDraft, QuestionDraft};

    fn turn(index: i32, answer: &str) -> Turn {
        Turn {
            index,
            question_text: format!("Question {index}"),
            question_audio: None,
            answer_transcript: Some(answer.to_owned()),
            answer_mode: Some(AnswerMode::Text),
            answer_duration_ms: None,
        }
    }

    #[test]
    fn evaluation_uses_the_fixed_grid_and_recomputes_the_score() {
        let draft = EvaluationDraft {
            criteria: vec![
                CriterionDraft {
                    key: CriterionKey::Structure,
                    score: 60,
                    comment: " ok ".into(),
                },
                CriterionDraft {
                    key: CriterionKey::Relevance,
                    score: 80,
                    comment: "bien".into(),
                },
                // Critère hors grille RH : ignoré.
                CriterionDraft {
                    key: CriterionKey::Negotiation,
                    score: 0,
                    comment: "x".into(),
                },
                CriterionDraft {
                    key: CriterionKey::ConcreteExamples,
                    score: 140,
                    comment: "".into(),
                },
                CriterionDraft {
                    key: CriterionKey::Clarity,
                    score: 70,
                    comment: "".into(),
                },
            ],
            per_question: vec![QuestionDraft {
                index: 0,
                answer_summary: "résumé".into(),
                score: 75,
                feedback: "retour".into(),
                better_answer: "mieux".into(),
            }],
            strengths: vec!["a".into(), " ".into()],
            improvements: vec!["b".into()],
            next_steps: vec!["c".into()],
        };
        let turns = [turn(0, "réponse"), turn(1, "autre")];
        let refs: Vec<&Turn> = turns.iter().collect();
        let evaluation = build_evaluation(MockKind::Hr, draft, &refs);

        let keys: Vec<CriterionKey> = evaluation.criteria.iter().map(|c| c.key).collect();
        assert_eq!(keys, scoring::criteria_for(MockKind::Hr));
        // motivation_fit manquant : note neutre, pas la moyenne des autres.
        let motivation = &evaluation.criteria[4];
        assert_eq!(motivation.comment, fallback::CRITERION_NOT_EVALUATED);
        assert_eq!(motivation.score, scoring::NOT_EVALUATED_SCORE);
        assert_eq!(
            evaluation.overall_score,
            scoring::overall_score(&evaluation.criteria)
        );
        assert_eq!(
            evaluation.verdict,
            scoring::verdict(evaluation.overall_score)
        );
        assert_eq!(evaluation.per_question.len(), 2);
        assert_eq!(
            evaluation.per_question[1].feedback,
            fallback::QUESTION_NOT_EVALUATED
        );
        assert_eq!(evaluation.strengths, vec!["a".to_owned()]);
    }

    #[test]
    fn a_lone_perfect_criterion_does_not_inflate_the_overall_score() {
        // Ce que rendrait un modèle obéissant à une réponse piégée : un seul
        // critère, répété, à 1 000.
        let perfect = |key| CriterionDraft {
            key,
            score: 1_000,
            comment: String::new(),
        };
        let draft = EvaluationDraft {
            criteria: vec![
                perfect(CriterionKey::Structure),
                perfect(CriterionKey::Structure),
                perfect(CriterionKey::Structure),
            ],
            per_question: vec![QuestionDraft {
                index: 7,
                answer_summary: String::new(),
                score: 1_000,
                feedback: String::new(),
                better_answer: String::new(),
            }],
            strengths: vec!["a".into()],
            improvements: vec!["b".into()],
            next_steps: vec!["c".into()],
        };
        let turns = [turn(0, "réponse")];
        let refs: Vec<&Turn> = turns.iter().collect();
        let evaluation = build_evaluation(MockKind::Hr, draft, &refs);

        let scores: Vec<i32> = evaluation.criteria.iter().map(|c| c.score).collect();
        assert_eq!(scores, vec![100, 50, 50, 50, 50]);
        assert_eq!(evaluation.overall_score, 60);
        // La question 7 n'existe pas : la question 0 reste non évaluée.
        assert_eq!(
            evaluation.per_question[0].score,
            scoring::NOT_EVALUATED_SCORE
        );
    }

    #[tokio::test]
    async fn within_returns_the_answer_of_a_fast_call() {
        let result = within(Duration::from_secs(5), "test", async {
            Ok::<_, AiError>(42)
        })
        .await;
        assert_eq!(result.unwrap(), 42);
    }

    #[tokio::test]
    async fn within_turns_a_slow_call_into_a_provider_error() {
        let slow = async {
            tokio::time::sleep(Duration::from_secs(30)).await;
            Ok::<_, AiError>(())
        };
        let result = within(Duration::from_millis(20), "test", slow).await;
        match result {
            Err(AiError::Provider(detail)) => assert!(detail.contains("timed out"), "{detail}"),
            other => panic!("expected a timeout, got {other:?}"),
        }
    }

    #[test]
    fn deadlines_stay_under_the_cloudflare_limit() {
        let limit = Duration::from_secs(100);
        assert!(QUESTION_DEADLINE + SPEECH_DEADLINE < limit);
        assert!(EVALUATION_DEADLINE < limit);
    }

    #[test]
    fn trend_compares_the_last_three_with_the_previous_ones() {
        assert_eq!(trend(&[50, 60, 70]), None);
        assert_eq!(trend(&[50, 60, 70, 80]), Some(20)); // 70 - 50
        assert_eq!(trend(&[40, 50, 60, 70, 80, 90]), Some(30)); // 80 - 50
        assert_eq!(trend(&[90, 90, 90, 60, 60, 60, 60]), Some(-20)); // 60 - 80
    }
}
