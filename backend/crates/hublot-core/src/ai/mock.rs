//! Fournisseur d'IA simulé : le **mode démo**.
//!
//! Utilisé en mode démo (`AI_DEMO_MODE`) pour qui n'a pas de clé, et dans les tests. Les réponses
//! sont **déterministes** (mêmes entrées → mêmes sorties), réalistes et en
//! français (ou en anglais si la langue demandée est `en`). Elles sont
//! construites à partir des données réelles de l'utilisateur (compétences,
//! offre, note), pour que la démonstration reste crédible sans aucune clé.

use async_trait::async_trait;
use serde_json::Value;

use crate::ai::context::keywords;
use crate::ai::structured::StructuredRequest;
use crate::ai::{
    AiError, AiProvider, AssistantRequest, CandidateAnswer, CriterionDraft, DeltaSender,
    EvaluationDraft, EvaluationRequest, InterviewSetup, InterviewTurnReply, InterviewTurnRequest,
    OfferAnalysisDraft, OfferAnalysisRequest, OfferSkillDraft, QuestionDraft, SkillDraft,
    StoryDraft, StoryExtractionRequest,
};
use crate::domain::{
    AssistantPage, CriterionKey, Language, MockDifficulty, MockKind, SkillImportance,
};
use crate::interview::focus_of;

/// Transcription renvoyée pour une réponse orale en mode démo.
pub const DEMO_TRANSCRIPT: &str = "[Transcription simulée en mode démo]";

/// Banque de questions par type d'entretien (français, anglais).
fn question_bank(kind: MockKind, language: Language) -> &'static [&'static str] {
    match (kind, language) {
        (MockKind::Hr, Language::Fr) => &[
            "Qu'est-ce qui vous a donné envie de postuler chez nous ?",
            "Racontez-moi une situation où vous avez dû gérer un désaccord dans une équipe.",
            "Quelle est la réalisation dont vous êtes le plus fier, et pourquoi ?",
            "Comment vous organisez-vous quand plusieurs priorités arrivent en même temps ?",
            "Parlez-moi d'un échec et de ce que vous en avez appris.",
            "Quelles sont vos attentes pour ce poste dans les deux prochaines années ?",
            "Comment décririez-vous votre manière de travailler en équipe ?",
            "Avez-vous des questions sur le poste ou sur l'entreprise ?",
        ],
        (MockKind::Hr, Language::En) => &[
            "What made you want to apply here?",
            "Tell me about a time you had to handle a disagreement in a team.",
            "What achievement are you most proud of, and why?",
            "How do you organise yourself when several priorities come at once?",
            "Tell me about a failure and what you learned from it.",
            "What do you expect from this role over the next two years?",
            "How would you describe the way you work in a team?",
            "Do you have any questions about the role or the company?",
        ],
        (MockKind::Technical, Language::Fr) => &[
            "Présentez-moi un projet technique récent : l'architecture et vos choix.",
            "Comment vous assurez-vous de la qualité de votre code au quotidien ?",
            "Décrivez un bug difficile que vous avez résolu et votre démarche.",
            "Comment concevriez-vous une API pour gérer des candidatures, avec la pagination et les droits d'accès ?",
            "Quelle différence faites-vous entre tests unitaires et tests d'intégration ? Donnez un exemple.",
            "Comment amélioreriez-vous les performances d'une requête SQL trop lente ?",
            "Quelle technologie avez-vous apprise récemment, et comment ?",
            "Comment gérez-vous la dette technique dans un projet ?",
        ],
        (MockKind::Technical, Language::En) => &[
            "Walk me through a recent technical project: the architecture and your choices.",
            "How do you make sure your code is of good quality day to day?",
            "Describe a hard bug you solved and how you approached it.",
            "How would you design an API to manage job applications, with pagination and access rights?",
            "What is the difference between unit and integration tests? Give an example.",
            "How would you speed up a SQL query that is too slow?",
            "Which technology did you learn recently, and how?",
            "How do you deal with technical debt in a project?",
        ],
        (MockKind::Mixed, Language::Fr) => &[
            "Qu'est-ce qui vous motive dans ce poste ?",
            "Présentez-moi un projet technique dont vous êtes fier.",
            "Racontez-moi une situation où vous avez dû convaincre quelqu'un.",
            "Comment abordez-vous un problème technique que vous ne connaissez pas ?",
            "Comment travaillez-vous avec des profils non techniques ?",
            "Quelle est votre plus grande marge de progression aujourd'hui ?",
            "Comment vous tenez-vous à jour dans votre domaine ?",
            "Où vous voyez-vous dans trois ans ?",
        ],
        (MockKind::Mixed, Language::En) => &[
            "What motivates you about this role?",
            "Tell me about a technical project you are proud of.",
            "Tell me about a time you had to convince someone.",
            "How do you approach a technical problem you have never seen?",
            "How do you work with non-technical colleagues?",
            "What is your main area for improvement today?",
            "How do you keep up to date in your field?",
            "Where do you see yourself in three years?",
        ],
        (MockKind::AnnualReview, Language::Fr) => &[
            "Quelles sont les trois réalisations de l'année dont vous êtes le plus fier ?",
            "Quels objectifs fixés l'an dernier avez-vous atteints, et lesquels non ?",
            "Quelle a été votre plus grande difficulté cette année, et comment l'avez-vous gérée ?",
            "De quel soutien ou de quelle formation auriez-vous besoin ?",
            "Comment évaluez-vous votre collaboration avec l'équipe ?",
            "Quels objectifs proposeriez-vous pour l'année prochaine ?",
            "Comment voyez-vous votre évolution dans l'entreprise ?",
            "Y a-t-il un sujet que vous souhaitez aborder avant de conclure ?",
        ],
        (MockKind::AnnualReview, Language::En) => &[
            "Which three achievements of the year are you most proud of?",
            "Which of last year's goals did you reach, and which not?",
            "What was your biggest difficulty this year, and how did you handle it?",
            "What support or training would you need?",
            "How do you assess your collaboration with the team?",
            "Which goals would you suggest for next year?",
            "How do you see your growth in the company?",
            "Is there anything you would like to discuss before we wrap up?",
        ],
        (MockKind::SalaryNegotiation, Language::Fr) => &[
            "Quel montant avez-vous en tête, et sur quoi vous appuyez-vous ?",
            "Quelles réalisations concrètes justifient cette augmentation ?",
            "Le budget est très serré cette année. Que proposez-vous ?",
            "Comment vous situez-vous par rapport au marché pour un poste comme le vôtre ?",
            "Si nous ne pouvons pas aller jusque-là, quelles autres contreparties seraient intéressantes pour vous ?",
            "Pourquoi maintenant, et pas lors de la prochaine revue annuelle ?",
            "Quels engagements êtes-vous prêt à prendre pour l'année à venir ?",
            "Que se passe-t-il pour vous si nous refusons ?",
        ],
        (MockKind::SalaryNegotiation, Language::En) => &[
            "What amount do you have in mind, and what do you base it on?",
            "Which concrete achievements justify this raise?",
            "The budget is very tight this year. What do you suggest?",
            "How do you compare with the market for a role like yours?",
            "If we cannot go that far, which other benefits would interest you?",
            "Why now, and not at the next annual review?",
            "What commitments are you ready to make for the coming year?",
            "What happens for you if we say no?",
        ],
    }
}

/// Questions sur une compétence visée. « La compétence » précède son nom : la
/// phrase reste correcte pour « Kubernetes » comme pour « Gestion de projet ».
fn focus_bank(language: Language) -> &'static [&'static str] {
    match language {
        Language::Fr => &[
            "Parlons de la compétence {skill}. Racontez-moi une situation où elle vous a servi, et le résultat obtenu.",
            "À ce poste, à quoi vous servirait la compétence {skill} au quotidien ? Prenez un exemple concret.",
            "Sur la compétence {skill}, quelle difficulté avez-vous rencontrée, et comment l'avez-vous dépassée ?",
            "Si je vous confiais demain une mission qui demande la compétence {skill}, par quoi commenceriez-vous ?",
            "Comment vérifiez-vous la qualité de votre travail quand il repose sur la compétence {skill} ?",
            "Comment expliqueriez-vous la compétence {skill} à une personne qui découvre le sujet ?",
            "Qu'avez-vous appris récemment sur la compétence {skill}, et qu'en avez-vous fait ?",
            "Quel progrès visez-vous sur la compétence {skill} dans les six prochains mois ?",
        ],
        Language::En => &[
            "Let's talk about {skill}. Tell me about a time it helped you, and the result you got.",
            "In this role, how would {skill} help you day to day? Give me a concrete example.",
            "What difficulty have you met with {skill}, and how did you overcome it?",
            "If I gave you a task that needs {skill} tomorrow, where would you start?",
            "How do you check the quality of your work when it relies on {skill}?",
            "How would you explain {skill} to someone who is new to it?",
            "What have you learned recently about {skill}, and what did you do with it?",
            "What progress are you aiming for with {skill} in the next six months?",
        ],
    }
}

/// Question du mode démo, aussi posée quand une vraie IA renvoie une question
/// vide : toujours la même pour une simulation et un index donnés.
pub fn fallback_question(setup: &InterviewSetup<'_>, index: i32) -> String {
    let count = setup.focus_skills.len();
    if let Some(skill) = focus_of(index, count) {
        let bank = focus_bank(setup.language);
        let already_asked = (1..index).filter(|i| focus_of(*i, count).is_some()).count();
        return bank[already_asked % bank.len()].replace("{skill}", &setup.focus_skills[skill]);
    }
    let bank = question_bank(setup.kind, setup.language);
    let position = usize::try_from(index.max(1) - 1).unwrap_or(0) % bank.len();
    bank[position].to_owned()
}

/// Question d'accueil en mode démo.
fn opening_question(request: &InterviewTurnRequest<'_>) -> String {
    let setup = &request.setup;
    let name = setup.candidate_name;
    let who = &setup.interviewer.name;
    let role = setup.interviewer.role.to_lowercase();
    match (setup.kind, setup.language, setup.target_round) {
        (MockKind::AnnualReview, Language::Fr, _) => format!(
            "Bonjour {name}, merci d'avoir pris ce temps. Pour démarrer notre entretien annuel, comment résumeriez-vous votre année en quelques mots ?"
        ),
        (MockKind::AnnualReview, Language::En, _) => format!(
            "Hello {name}, thank you for taking the time. To start our annual review, how would you sum up your year in a few words?"
        ),
        (MockKind::SalaryNegotiation, Language::Fr, _) => format!(
            "Bonjour {name}, je suis {who}, {role}. Vous avez souhaité parler de votre rémunération : je vous écoute, qu'est-ce qui motive votre demande ?"
        ),
        (MockKind::SalaryNegotiation, Language::En, _) => format!(
            "Hello {name}, I am {who}, {role}. You asked to talk about your salary: I am listening, what motivates your request?"
        ),
        (_, Language::Fr, round) if round > 1 => format!(
            "Bonjour {name}, ravie de vous retrouver pour ce tour {round}. Je suis {who}, {role}. Pour commencer, qu'avez-vous retenu de nos premiers échanges ?"
        ),
        (_, Language::En, round) if round > 1 => format!(
            "Hello {name}, glad to see you again for round {round}. I am {who}, {role}. To start, what did you take away from our first conversations?"
        ),
        (_, Language::Fr, _) => format!(
            "Bonjour {name}, je suis {who}, {role}. Merci d'être là. Pour commencer, pouvez-vous vous présenter en quelques minutes ?"
        ),
        (_, Language::En, _) => format!(
            "Hello {name}, I am {who}, {role}. Thank you for coming. To start, could you introduce yourself in a few minutes?"
        ),
    }
}

/// Nombre de mots d'une réponse (base de la notation simulée).
fn word_count(text: &str) -> usize {
    text.split_whitespace().count()
}

/// Note simulée d'une réponse : plus elle est développée et concrète, mieux
/// elle est notée ; la difficulté décale la note.
fn answer_score(answer: &str, difficulty: MockDifficulty) -> i32 {
    let words = word_count(answer) as i32;
    let concrete = answer.chars().any(|c| c.is_ascii_digit())
        || answer.to_lowercase().contains("par exemple")
        || answer.to_lowercase().contains("for example");
    let base = 35 + words.min(60) / 2 + if concrete { 12 } else { 0 };
    let shift = match difficulty {
        MockDifficulty::Easy => 6,
        MockDifficulty::Standard => 0,
        MockDifficulty::Hard => -8,
    };
    (base + shift).clamp(20, 92)
}

/// Commentaire simulé d'un critère selon sa note.
fn criterion_comment(key: CriterionKey, score: i32, language: Language) -> String {
    let level = match score {
        75.. => 0,
        55..=74 => 1,
        _ => 2,
    };
    let fr = match (key, level) {
        (CriterionKey::Structure, 0) => {
            "Réponses bien construites : contexte, action et résultat se suivent clairement."
        }
        (CriterionKey::Structure, 1) => {
            "La structure est présente mais le résultat arrive tard ; pensez à la méthode STAR."
        }
        (CriterionKey::Structure, _) => {
            "Les réponses manquent de fil conducteur : situation, tâche, action, résultat."
        }
        (CriterionKey::Relevance, 0) => "Les réponses collent bien aux questions posées.",
        (CriterionKey::Relevance, 1) => "Globalement pertinent, avec quelques digressions.",
        (CriterionKey::Relevance, _) => {
            "Plusieurs réponses s'éloignent de la question : reformulez-la avant de répondre."
        }
        (CriterionKey::ConcreteExamples, 0) => "Bons exemples concrets, appuyés sur des chiffres.",
        (CriterionKey::ConcreteExamples, 1) => {
            "Quelques exemples, mais trop peu de résultats mesurables."
        }
        (CriterionKey::ConcreteExamples, _) => {
            "Il manque des exemples précis : citez un projet, un chiffre, une date."
        }
        (CriterionKey::Clarity, 0) => "Expression claire et posée.",
        (CriterionKey::Clarity, 1) => "Discours compréhensible, quelques phrases à raccourcir.",
        (CriterionKey::Clarity, _) => "Réponses trop courtes ou confuses : développez davantage.",
        (CriterionKey::TechnicalDepth, 0) => "Bonne maîtrise technique, choix argumentés.",
        (CriterionKey::TechnicalDepth, 1) => {
            "Base technique correcte, à approfondir sur les compromis."
        }
        (CriterionKey::TechnicalDepth, _) => {
            "La profondeur technique est insuffisante : expliquez le pourquoi de vos choix."
        }
        (CriterionKey::MotivationFit, 0) => "Motivation sincère et bien reliée au poste.",
        (CriterionKey::MotivationFit, 1) => {
            "Motivation présente, à relier davantage à l'entreprise."
        }
        (CriterionKey::MotivationFit, _) => {
            "La motivation reste générale : renseignez-vous sur l'entreprise."
        }
        (CriterionKey::Negotiation, 0) => "Demande argumentée et alternatives bien préparées.",
        (CriterionKey::Negotiation, 1) => "Arguments présents, préparez une position de repli.",
        (CriterionKey::Negotiation, _) => {
            "Demande peu étayée : appuyez-vous sur vos réalisations et le marché."
        }
    };
    let en = match level {
        0 => "Strong on this criterion.",
        1 => "Fair, with room for improvement.",
        _ => "Needs work on this criterion.",
    };
    match language {
        Language::Fr => fr.to_owned(),
        Language::En => en.to_owned(),
    }
}

/// Commentaire simulé d'une compétence visée : ce que les réponses montrent,
/// puis le prochain progrès. À partir de 70, l'interface propose de la marquer
/// acquise : le commentaire dit la même chose.
fn skill_comment(skill: &str, score: i32, language: Language) -> String {
    let text = match (language, score) {
        (Language::Fr, 70..) => {
            "Vos exemples prouvent la compétence {skill}. Gardez le plus parlant pour l'entretien."
        }
        (Language::Fr, 55..=69) => {
            "Vos réponses montrent de bonnes bases sur la compétence {skill}. Ajoutez un résultat chiffré."
        }
        (Language::Fr, _) => {
            "Vos réponses restent générales sur la compétence {skill}. Préparez une situation vécue : le problème, vos actions, le résultat."
        }
        (Language::En, 70..) => {
            "Your examples prove your {skill} skills. Keep the most telling one for the interview."
        }
        (Language::En, 55..=69) => {
            "Your answers show a good grounding in {skill}. Add a measurable result."
        }
        (Language::En, _) => {
            "Your answers about {skill} stay general. Prepare a real situation: the problem, your actions, the result."
        }
    };
    text.replace("{skill}", skill)
}

/// Compétences courantes repérées dans les offres pour simuler les « écarts ».
const KNOWN_SKILLS: &[&str] = &[
    "rust",
    "python",
    "java",
    "javascript",
    "typescript",
    "react",
    "vue",
    "angular",
    "node",
    "docker",
    "kubernetes",
    "terraform",
    "aws",
    "azure",
    "gcp",
    "sql",
    "postgresql",
    "mysql",
    "mongodb",
    "redis",
    "kafka",
    "git",
    "linux",
    "devops",
    "agile",
    "scrum",
    "api",
    "graphql",
    "excel",
    "power",
    "figma",
    "anglais",
    "english",
    "management",
    "comptabilité",
    "marketing",
    "seo",
    "vente",
    "négociation",
    "communication",
];

/// Nom affiché d'une compétence de [`KNOWN_SKILLS`] ; `None` pour un mot trop
/// vague pour en être une.
fn skill_label(skill: &str) -> Option<String> {
    Some(match skill {
        "api" | "power" => return None,
        "javascript" => "JavaScript".to_owned(),
        "typescript" => "TypeScript".to_owned(),
        "postgresql" => "PostgreSQL".to_owned(),
        "mysql" => "MySQL".to_owned(),
        "mongodb" => "MongoDB".to_owned(),
        "graphql" => "GraphQL".to_owned(),
        "node" => "Node.js".to_owned(),
        "devops" => "DevOps".to_owned(),
        "english" => "Anglais".to_owned(),
        "aws" | "gcp" | "sql" | "seo" => skill.to_uppercase(),
        _ => {
            let mut letters = skill.chars();
            let first = letters.next()?;
            first.to_uppercase().chain(letters).collect()
        }
    })
}

/// Compétences repérées dans l'offre : celles du profil, puis les compétences
/// courantes. Une phrase qui parle d'un « plus » donne une importance moindre.
fn offer_skills(request: &OfferAnalysisRequest<'_>) -> Vec<OfferSkillDraft> {
    let text = format!(
        "{}.\n{}",
        request.job_title,
        request.offer_text.unwrap_or_default()
    )
    .to_lowercase();
    let sentences = split_sentences(&text);
    let importance = |needle: &str| {
        let optional = sentences.iter().filter(|s| s.contains(needle)).all(|s| {
            ["un plus", "apprécié", "idéalement", "nice to have"]
                .iter()
                .any(|hint| s.contains(hint))
        });
        if optional {
            SkillImportance::NiceToHave
        } else {
            SkillImportance::Required
        }
    };
    let mut skills: Vec<OfferSkillDraft> = Vec::new();
    for skill in request.profile_skills {
        let needle = skill.to_lowercase();
        if text.contains(&needle) {
            skills.push(OfferSkillDraft {
                name: skill.clone(),
                importance: importance(&needle),
                covered: true,
            });
        }
    }
    let words = keywords(&text);
    for skill in KNOWN_SKILLS {
        let Some(name) = skill_label(skill) else {
            continue;
        };
        let known = skills.iter().any(|s| s.name.to_lowercase().contains(skill));
        if !known && words.iter().any(|w| w == skill) {
            skills.push(OfferSkillDraft {
                name,
                importance: importance(skill),
                covered: false,
            });
        }
    }
    skills
}

/// Fournisseur simulé, sans état.
#[derive(Debug, Clone, Copy, Default)]
pub struct MockProvider;

/// Choisit le texte français ou anglais.
fn tr(language: Language, fr: &str, en: &str) -> String {
    match language {
        Language::Fr => fr.to_owned(),
        Language::En => en.to_owned(),
    }
}

#[async_trait]
impl AiProvider for MockProvider {
    fn is_mock(&self) -> bool {
        true
    }

    async fn analyze_offer(
        &self,
        request: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        let lang = request.language;
        let offer = format!(
            "{} {}",
            request.job_title,
            request.offer_text.unwrap_or_default()
        )
        .to_lowercase();

        let matched: Vec<&String> = request
            .profile_skills
            .iter()
            .filter(|skill| offer.contains(&skill.to_lowercase()))
            .collect();
        let offer_words = keywords(&offer);
        let gaps: Vec<String> = KNOWN_SKILLS
            .iter()
            .filter(|skill| offer_words.iter().any(|w| w == *skill))
            .filter(|skill| {
                !request
                    .profile_skills
                    .iter()
                    .any(|s| s.to_lowercase().contains(**skill))
            })
            .take(4)
            .map(|skill| skill.to_string())
            .collect();

        let score = (55 + 9 * matched.len() as i32 - 5 * gaps.len() as i32).clamp(35, 92);
        let job = request.job_title;
        let company = request.company;

        let mut strengths: Vec<String> = matched
            .iter()
            .take(4)
            .map(|skill| match lang {
                Language::Fr => {
                    format!("Votre compétence en {skill} correspond directement à l'offre.")
                }
                Language::En => format!("Your {skill} skills directly match the offer."),
            })
            .collect();
        if strengths.is_empty() {
            strengths.push(tr(
                lang,
                "Votre motivation pour ce poste et votre capacité d'apprentissage sont des atouts à mettre en avant.",
                "Your motivation for this role and your ability to learn are strengths to highlight.",
            ));
        }
        strengths.push(tr(
            lang,
            "Vos réalisations passées peuvent être racontées au format STAR pour convaincre.",
            "Your past achievements can be told in the STAR format to convince the recruiter.",
        ));

        let mut gap_texts: Vec<String> = gaps
            .iter()
            .map(|skill| match lang {
                Language::Fr => format!("L'offre mentionne {skill}, absent de votre profil : préparez une réponse honnête et un plan pour monter en compétence."),
                Language::En => format!("The offer mentions {skill}, which is missing from your profile: prepare an honest answer and a learning plan."),
            })
            .collect();
        if request.offer_text.is_none() {
            gap_texts.push(tr(
                lang,
                "Le texte de l'offre n'a pas été fourni : l'analyse repose seulement sur l'intitulé du poste.",
                "The job description was not provided: this analysis only relies on the job title.",
            ));
        }

        Ok(OfferAnalysisDraft {
            score,
            summary: match lang {
                Language::Fr => format!(
                    "Profil {} pour le poste de {job} chez {company} : {} compétence(s) de l'offre déjà maîtrisée(s), {} point(s) à préparer.",
                    if score >= 70 { "solide" } else { "partiellement adapté" },
                    matched.len(),
                    gap_texts.len()
                ),
                Language::En => format!(
                    "{} profile for the {job} position at {company}: {} skill(s) from the offer already mastered, {} point(s) to prepare.",
                    if score >= 70 { "Strong" } else { "Partially suitable" },
                    matched.len(),
                    gap_texts.len()
                ),
            },
            strengths,
            gaps: gap_texts,
            likely_questions: match lang {
                Language::Fr => vec![
                    format!("Pourquoi souhaitez-vous rejoindre {company} ?"),
                    format!("Qu'est-ce qui vous attire dans le poste de {job} ?"),
                    "Racontez-nous un projet dont vous êtes particulièrement fier.".to_owned(),
                    "Décrivez une difficulté technique ou relationnelle et la façon dont vous l'avez surmontée.".to_owned(),
                    "Où vous voyez-vous dans trois ans ?".to_owned(),
                ],
                Language::En => vec![
                    format!("Why do you want to join {company}?"),
                    format!("What attracts you to the {job} position?"),
                    "Tell us about a project you are particularly proud of.".to_owned(),
                    "Describe a technical or interpersonal difficulty and how you overcame it.".to_owned(),
                    "Where do you see yourself in three years?".to_owned(),
                ],
            },
            advice: vec![
                tr(lang, "Préparez deux ou trois histoires STAR chiffrées liées aux missions de l'offre.", "Prepare two or three quantified STAR stories linked to the offer's missions."),
                tr(lang, "Renseignez-vous sur l'entreprise : produit, clients, actualité récente.", "Research the company: product, customers, recent news."),
                tr(lang, "Entraînez-vous avec une simulation d'entretien dans Hublot.", "Practise with a mock interview in Hublot."),
            ],
            skills: offer_skills(request),
        })
    }

    async fn extract_stories(
        &self,
        request: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        let lang = request.language;
        let paragraphs: Vec<&str> = request
            .note_content
            .split("\n\n")
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .collect();
        if paragraphs.is_empty() {
            return Ok(Vec::new());
        }
        // Une note longue en plusieurs paragraphes donne deux histoires.
        let chunks: Vec<&str> =
            if paragraphs.len() >= 2 && request.note_content.chars().count() > 400 {
                paragraphs.into_iter().take(2).collect()
            } else {
                vec![request.note_content.trim()]
            };

        let mut skills: Vec<String> = request.note_tags.to_vec();
        let words = keywords(request.note_content);
        for skill in KNOWN_SKILLS {
            if words.iter().any(|w| w == skill)
                && !skills.iter().any(|s| s.eq_ignore_ascii_case(skill))
            {
                skills.push((*skill).to_owned());
            }
        }
        skills.truncate(6);

        Ok(chunks
            .iter()
            .enumerate()
            .map(|(index, chunk)| {
                let sentences = split_sentences(chunk);
                let first = sentences.first().cloned().unwrap_or_default();
                let last = sentences.last().cloned().unwrap_or_default();
                let middle = if sentences.len() > 2 {
                    sentences[1..sentences.len() - 1].join(" ")
                } else {
                    chunk.to_string()
                };
                StoryDraft {
                    title: if index == 0 {
                        request.note_title.to_owned()
                    } else {
                        format!("{} (2)", request.note_title)
                    },
                    situation: first,
                    task: tr(
                        lang,
                        "Je devais faire avancer ce sujet et obtenir un résultat concret pour l'équipe.",
                        "I had to move this topic forward and deliver a concrete result for the team.",
                    ),
                    action: middle,
                    result: if sentences.len() > 1 {
                        last
                    } else {
                        tr(
                            lang,
                            "Résultat à préciser : ajoutez un chiffre (temps gagné, coût évité, satisfaction).",
                            "Result to specify: add a number (time saved, cost avoided, satisfaction).",
                        )
                    },
                    skills: skills.clone(),
                }
            })
            .collect())
    }

    async fn interview_next(
        &self,
        request: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        let setup = &request.setup;
        let lang = setup.language;
        let (transcript, answer_text) = match request.answer {
            None => (String::new(), String::new()),
            Some(CandidateAnswer::Text(text)) => (text.to_owned(), text.to_owned()),
            Some(CandidateAnswer::Audio(_)) => (DEMO_TRANSCRIPT.to_owned(), String::new()),
        };
        let next_question = if request.answer.is_none() {
            opening_question(request)
        } else if !request.wants_next_question {
            String::new()
        } else if setup.difficulty == MockDifficulty::Hard
            && !answer_text.is_empty()
            && word_count(&answer_text) < 12
        {
            // Relance : la réponse est trop courte pour une difficulté élevée.
            tr(
                lang,
                "Pouvez-vous être plus précis ? Donnez-moi un exemple concret, avec un résultat chiffré.",
                "Could you be more specific? Give me a concrete example with a measurable result.",
            )
        } else {
            fallback_question(setup, request.next_index)
        };
        let interviewer_note = if request.answer.is_none() {
            String::new()
        } else if answer_text.is_empty() {
            tr(
                lang,
                "Réponse orale (mode démo).",
                "Spoken answer (demo mode).",
            )
        } else {
            match lang {
                Language::Fr => format!("Réponse de {} mots.", word_count(&answer_text)),
                Language::En => format!("{}-word answer.", word_count(&answer_text)),
            }
        };
        Ok(InterviewTurnReply {
            transcript,
            next_question,
            interviewer_note,
        })
    }

    async fn evaluate_interview(
        &self,
        request: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        let setup = &request.setup;
        let lang = setup.language;
        let difficulty = setup.difficulty;
        let per_question: Vec<QuestionDraft> = request
            .exchanges
            .iter()
            .map(|exchange| {
                let score = answer_score(exchange.answer, difficulty);
                let words = word_count(exchange.answer);
                QuestionDraft {
                    index: exchange.index,
                    answer_summary: match lang {
                        Language::Fr if exchange.answer == DEMO_TRANSCRIPT => {
                            "Réponse orale (transcription simulée en mode démo).".to_owned()
                        }
                        Language::En if exchange.answer == DEMO_TRANSCRIPT => {
                            "Spoken answer (simulated transcription in demo mode).".to_owned()
                        }
                        Language::Fr => format!("Réponse de {words} mots."),
                        Language::En => format!("{words}-word answer."),
                    },
                    score,
                    feedback: if score >= 65 {
                        tr(lang, "Réponse claire et développée. Ajoutez un résultat chiffré pour la rendre mémorable.", "Clear and developed answer. Add a measurable result to make it memorable.")
                    } else {
                        tr(lang, "Réponse trop courte ou trop générale. Appuyez-vous sur un exemple précis de votre parcours.", "Answer too short or too general. Rely on a precise example from your background.")
                    },
                    better_answer: match lang {
                        Language::Fr => format!(
                            "Pour « {} », je partirais d'une situation précise de mon parcours : le contexte et l'enjeu (situation), mon rôle (tâche), les actions que j'ai menées moi-même (action), puis un résultat chiffré (résultat), par exemple un délai réduit ou un objectif dépassé.",
                            exchange.question
                        ),
                        Language::En => format!(
                            "For \"{}\", I would start from a precise situation in my background: the context and stakes (situation), my role (task), the actions I personally took (action), then a measurable result (result), for example a shorter delay or a target exceeded.",
                            exchange.question
                        ),
                    },
                }
            })
            .collect();

        let average = if per_question.is_empty() {
            40
        } else {
            per_question.iter().map(|q| q.score).sum::<i32>() / per_question.len() as i32
        };
        // Décalages fixes par critère : la grille n'est pas uniforme, mais reste
        // parfaitement déterministe.
        const OFFSETS: [i32; 7] = [0, 4, -3, 2, -5, 1, -2];
        let criteria = request
            .criteria
            .iter()
            .enumerate()
            .map(|(position, key)| {
                let score = (average + OFFSETS[position % OFFSETS.len()]).clamp(0, 100);
                CriterionDraft {
                    key: *key,
                    score,
                    comment: criterion_comment(*key, score, lang),
                }
            })
            .collect();

        // Une compétence se note sur les réponses aux questions qui la visaient.
        let focus_count = setup.focus_skills.len();
        let skills = (0..focus_count)
            .filter_map(|skill| {
                let scores: Vec<i32> = request
                    .exchanges
                    .iter()
                    .filter(|exchange| focus_of(exchange.index, focus_count) == Some(skill))
                    .map(|exchange| answer_score(exchange.answer, difficulty))
                    .collect();
                let score = scores
                    .iter()
                    .sum::<i32>()
                    .checked_div(scores.len() as i32)?;
                Some(SkillDraft {
                    number: skill as i32 + 1,
                    score,
                    comment: skill_comment(&setup.focus_skills[skill], score, lang),
                })
            })
            .collect();

        Ok(EvaluationDraft {
            criteria,
            per_question,
            skills,
            strengths: vec![
                tr(
                    lang,
                    "Vous êtes allé au bout de la simulation : la régularité paie.",
                    "You completed the mock interview: consistency pays off.",
                ),
                tr(
                    lang,
                    "Ton courtois et professionnel tout au long de l'échange.",
                    "Polite and professional tone throughout.",
                ),
            ],
            improvements: vec![
                tr(
                    lang,
                    "Structurer chaque réponse avec la méthode STAR.",
                    "Structure each answer with the STAR method.",
                ),
                tr(
                    lang,
                    "Citer au moins un résultat chiffré par réponse.",
                    "Quote at least one measurable result per answer.",
                ),
            ],
            next_steps: vec![
                tr(
                    lang,
                    "Ajoutez deux réalisations STAR à votre mémoire de carrière.",
                    "Add two STAR achievements to your career memory.",
                ),
                tr(
                    lang,
                    "Refaites une simulation en difficulté supérieure dans quelques jours.",
                    "Do another mock interview at a higher difficulty in a few days.",
                ),
            ],
        })
    }

    async fn synthesize_speech(
        &self,
        _text: &str,
        _voice: &str,
        _language: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        // Pas d'audio en mode démo : le navigateur lit la question
        // (window.speechSynthesis), comme prévu par le contrat.
        Ok(None)
    }

    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        Ok(request.demo.clone())
    }

    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }

    async fn assistant_reply(
        &self,
        request: &AssistantRequest<'_>,
        deltas: &DeltaSender,
    ) -> Result<String, AiError> {
        let answer = demo_assistant_answer(request.page, request.display_name);
        // Le texte arrive mot à mot, comme une vraie réponse en flux.
        for piece in answer.split_inclusive(' ') {
            let _ = deltas.send(piece.to_owned());
            tokio::time::sleep(DEMO_STREAM_PAUSE).await;
        }
        Ok(answer)
    }
}

/// Pause entre deux mots d'une réponse de démonstration.
const DEMO_STREAM_PAUSE: std::time::Duration = std::time::Duration::from_millis(25);

/// Réponse de démonstration de Hublot, adaptée à la page ouverte.
fn demo_assistant_answer(page: AssistantPage, display_name: &str) -> String {
    let first_name = display_name.split_whitespace().next().unwrap_or_default();
    let greeting = if first_name.is_empty() {
        "Bonjour.".to_owned()
    } else {
        format!("Bonjour {first_name}.")
    };
    let advice = match page {
        AssistantPage::Dashboard | AssistantPage::Applications => {
            "Commencez par les relances dues : un message court, qui rappelle le poste et une réalisation précise, suffit souvent.\n\n- Relancez les candidatures envoyées il y a plus d'une semaine.\n- Notez la date de relance dans chaque candidature."
        }
        AssistantPage::Offers => {
            "Commencez par les offres qui citent le plus de vos compétences, publiées cette semaine : une réponse rapide passe souvent avant les autres."
        }
        AssistantPage::Comparison => {
            "Regardez d'abord ce qui ne se négocie pas pour vous : le lieu, le contrat, le salaire. Ensuite, comparez les compétences que chaque poste vous ferait gagner."
        }
        AssistantPage::Skills => {
            "Travaillez d'abord la compétence que le plus d'annonces demandent. Une heure par semaine et un petit projet à montrer valent mieux qu'un long cours."
        }
        AssistantPage::Application => {
            "Pour cette candidature, relisez l'offre et choisissez deux réalisations de votre mémoire de carrière qui y répondent. Vous pourrez ensuite lancer une simulation d'entretien sur ce poste."
        }
        AssistantPage::Journal => {
            "Une note utile raconte une situation, ce que vous avez fait et le résultat obtenu. Hublot AI peut ensuite en tirer une réalisation au format STAR, sauf si la note est privée."
        }
        AssistantPage::Memory => {
            "Une bonne réalisation tient en quatre temps : la situation, votre mission, vos actions et un résultat chiffré si possible. Gardez celles qui reviennent souvent dans les offres."
        }
        AssistantPage::Interviews | AssistantPage::InterviewResults => {
            "Avant une simulation, choisissez le type d'entretien et la candidature visée. Après, reprenez la question la moins bien notée et préparez une meilleure réponse."
        }
        AssistantPage::Settings | AssistantPage::Other => {
            "Je peux vous aider à préparer une candidature, une relance ou un entretien à partir de vos données dans Hublot."
        }
    };
    format!(
        "{greeting} {advice}\n\nCeci est une réponse de démonstration : ajoutez votre clé Gemini dans les paramètres pour que je réponde vraiment."
    )
}

/// Découpe un texte en phrases (sur `.`, `!`, `?` et les retours à la ligne).
fn split_sentences(text: &str) -> Vec<String> {
    let mut sentences = Vec::new();
    let mut current = String::new();
    for c in text.chars() {
        if c == '\n' {
            push_sentence(&mut sentences, &mut current);
            continue;
        }
        current.push(c);
        if matches!(c, '.' | '!' | '?') {
            push_sentence(&mut sentences, &mut current);
        }
    }
    push_sentence(&mut sentences, &mut current);
    sentences
}

fn push_sentence(sentences: &mut Vec<String>, current: &mut String) {
    let sentence = current.trim();
    if !sentence.is_empty() {
        sentences.push(sentence.to_owned());
    }
    current.clear();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::Exchange;
    use crate::domain::interview::Interviewer;
    use crate::interview::personas;

    fn offer_request<'a>(skills: &'a [String], offer: Option<&'a str>) -> OfferAnalysisRequest<'a> {
        OfferAnalysisRequest {
            language: Language::Fr,
            context: "",
            company: "Acme",
            job_title: "Développeur backend Rust",
            offer_text: offer,
            profile_skills: skills,
            known_skills: &[],
        }
    }

    #[tokio::test]
    async fn offer_analysis_is_deterministic_and_grounded() {
        let skills = vec!["Rust".to_owned(), "PostgreSQL".to_owned()];
        let offer = Some("Nous cherchons un profil Rust et PostgreSQL, Kubernetes apprécié.");
        let first = MockProvider
            .analyze_offer(&offer_request(&skills, offer))
            .await
            .unwrap();
        let second = MockProvider
            .analyze_offer(&offer_request(&skills, offer))
            .await
            .unwrap();
        assert_eq!(first, second);
        assert!((0..=100).contains(&first.score));
        assert!(first.strengths.iter().any(|s| s.contains("Rust")));
        assert!(first.gaps.iter().any(|g| g.contains("kubernetes")));
        assert!(first.summary.contains("Acme"));
    }

    #[tokio::test]
    async fn offer_skills_say_what_is_covered_and_what_is_a_plus() {
        let skills = vec!["PostgreSQL".to_owned()];
        let offer = Some("Rust et PostgreSQL au quotidien. Kubernetes apprécié.");
        let analysis = MockProvider
            .analyze_offer(&offer_request(&skills, offer))
            .await
            .unwrap();
        let seen: Vec<(&str, bool, bool)> = analysis
            .skills
            .iter()
            .map(|s| {
                let required = s.importance == SkillImportance::Required;
                (s.name.as_str(), required, s.covered)
            })
            .collect();
        assert_eq!(
            seen,
            [
                ("PostgreSQL", true, true),
                ("Rust", true, false),
                ("Kubernetes", false, false)
            ]
        );
    }

    /// Simulation ciblée sur ces compétences, en mode démo.
    fn practice<'a>(
        interviewer: &'a Interviewer,
        focus_skills: &'a [String],
    ) -> InterviewSetup<'a> {
        InterviewSetup {
            kind: MockKind::Mixed,
            difficulty: MockDifficulty::Standard,
            language: Language::Fr,
            question_count: 6,
            target_round: 1,
            interviewer,
            candidate_name: "Alex",
            focus_skills,
        }
    }

    #[test]
    fn targeted_questions_name_the_skill_and_never_repeat() {
        let nadia = personas::interviewer(MockKind::Mixed, Language::Fr);
        let focus = ["Kubernetes".to_owned(), "Gestion de projet".to_owned()];
        let setup = practice(&nadia, &focus);
        let questions: Vec<String> = (1..6).map(|i| fallback_question(&setup, i)).collect();
        let naming = |skill: &str| questions.iter().filter(|q| q.contains(skill)).count();
        assert_eq!(naming("la compétence Kubernetes"), 2, "{questions:?}");
        assert_eq!(naming("la compétence Gestion de projet"), 2);
        let distinct: std::collections::HashSet<&String> = questions.iter().collect();
        assert_eq!(distinct.len(), questions.len());

        // Sans compétence visée, les questions ne changent pas.
        let general = practice(&nadia, &[]);
        for (index, question) in (1..).zip(question_bank(MockKind::Mixed, Language::Fr)) {
            assert_eq!(fallback_question(&general, index), *question);
        }
    }

    #[tokio::test]
    async fn a_skill_is_scored_on_the_questions_about_it() {
        let nadia = personas::interviewer(MockKind::Mixed, Language::Fr);
        let focus = ["Kubernetes", "Rust", "Anglais"].map(str::to_owned);
        let good = "Par exemple, j'ai migré douze services en trois semaines. ".repeat(8);
        let answers = ["Bonjour.", good.as_str(), "Un peu."];
        let exchanges: Vec<Exchange<'_>> = (0..)
            .zip(answers)
            .map(|(index, answer)| Exchange {
                index,
                question: "",
                answer,
            })
            .collect();
        let draft = MockProvider
            .evaluate_interview(&EvaluationRequest {
                setup: practice(&nadia, &focus),
                context: "",
                exchanges: &exchanges,
                criteria: &[CriterionKey::Clarity],
            })
            .await
            .unwrap();
        // Arrêté avant la question sur l'anglais : pas de note pour elle.
        let numbers: Vec<i32> = draft.skills.iter().map(|s| s.number).collect();
        assert_eq!(numbers, [1, 2]);
        assert!(draft.skills[0].score >= 70 && draft.skills[1].score < 55);
        assert!(draft.skills[0].comment.contains("Kubernetes"));
    }

    #[tokio::test]
    async fn long_notes_give_two_stories_and_short_ones_one() {
        let long = format!(
            "{}\n\n{}",
            "La base clients saturait chaque lundi. J'ai analysé les requêtes lentes. Le temps de réponse a été divisé par trois.".repeat(3),
            "Le déploiement prenait une heure. J'ai automatisé la CI avec Docker. Il prend maintenant dix minutes.".repeat(3)
        );
        let tags = vec!["postgres".to_owned()];
        let request = StoryExtractionRequest {
            language: Language::Fr,
            context: "",
            note_title: "Sprint 12",
            note_content: &long,
            note_tags: &tags,
        };
        let stories = MockProvider.extract_stories(&request).await.unwrap();
        assert_eq!(stories.len(), 2);
        assert!(stories[0].skills.contains(&"postgres".to_owned()));
        assert!(stories[1].skills.contains(&"docker".to_owned()));

        let short = StoryExtractionRequest {
            note_content: "J'ai animé la rétrospective.",
            ..request
        };
        assert_eq!(MockProvider.extract_stories(&short).await.unwrap().len(), 1);
    }
}
