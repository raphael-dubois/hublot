/**
 * IA de démonstration du backend simulé : analyses d'offre, histoires STAR,
 * questions d'entretien et évaluations **déterministes** (mêmes entrées, même
 * sortie). Elle reproduit le « mode démo IA » du contrat, sans aucun appel externe.
 */
import type {
  Application,
  CareerStory,
  CriterionKey,
  Evaluation,
  EvaluationCriterion,
  Interviewer,
  Language,
  MatchAnalysis,
  MockInterview,
  MockKind,
  Note,
  OfferSkill,
  Profile,
  Turn,
} from '../api/types';
import { CRITERIA_BY_KIND } from '../lib/enums';
import { criterionLabels } from '../lib/labels';
import { skillKey } from './skillKey';
import { focusQuestion, scoreSkills } from './targetedPractice';
import { nowIso } from './time';

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Petit hachage stable pour varier les sorties sans hasard. */
function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/** Mots-clés techniques et transverses repérés dans les offres. */
const KEYWORDS = [
  'Rust',
  'Go',
  'Python',
  'Java',
  'TypeScript',
  'JavaScript',
  'React',
  'Node.js',
  'PostgreSQL',
  'SQL',
  'Docker',
  'Kubernetes',
  'AWS',
  'Azure',
  'GCP',
  'CI/CD',
  'Git',
  'API REST',
  'GraphQL',
  'Linux',
  'Agile',
  'Scrum',
  'Anglais',
  'Management',
  'Excel',
  'Communication',
];

function keywordsIn(text: string): string[] {
  const haystack = normalize(text);
  return KEYWORDS.filter((keyword) => {
    const needle = normalize(keyword);
    // Mots courts (Go, SQL, AWS) : on exige une frontière de mot.
    if (needle.length <= 3)
      return new RegExp(
        `(^|[^a-z])${needle.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}([^a-z]|$)`,
      ).test(haystack);
    return haystack.includes(needle);
  });
}

// ---------------------------------------------------------------------------
// Analyse d'offre
// ---------------------------------------------------------------------------

/** Compétences demandées par l'annonce ; « un plus » ou « apprécié » en adoucit une. */
function offerSkills(names: string[], text: string, owned: Set<string>): OfferSkill[] {
  const sentences = normalize(text).split(/[.!?\n]+/);
  return names.map((name) => {
    const cited = sentences.filter((sentence) => sentence.includes(normalize(name)));
    const optional =
      cited.length > 0 && cited.every((sentence) => /un plus|appreci|idealement/.test(sentence));
    return {
      key: skillKey(name),
      name,
      importance: optional ? 'nice_to_have' : 'required',
      covered: owned.has(normalize(name)),
    };
  });
}

/** Analyse de compatibilité déterministe entre une offre et un profil. */
export function analyzeOffer(profile: Profile, application: Application): MatchAnalysis {
  const offer = `${application.job_title} ${application.offer_text ?? ''}`;
  const required = keywordsIn(offer);
  const owned = new Set(profile.skills.map(normalize));
  const strengthsSkills = required.filter((k) => owned.has(normalize(k)));
  const gapSkills = required.filter((k) => !owned.has(normalize(k)));
  const roleMatch =
    profile.target_role !== null &&
    normalize(application.job_title).includes(normalize(profile.target_role).split(' ')[0] ?? '');

  const levelBonus = { none: 0, junior: 4, intermediate: 8, senior: 10 }[
    profile.experience_level ?? 'none'
  ];
  const score = clamp(
    48 + strengthsSkills.length * 9 - gapSkills.length * 5 + (roleMatch ? 8 : 0) + levelBonus,
    18,
    96,
  );

  const strengths = [
    ...strengthsSkills.map((k) => `Vous maîtrisez ${k}, explicitement demandé dans l'offre.`),
    ...(roleMatch ? [`Le poste correspond à votre cap : ${profile.target_role ?? ''}.`] : []),
    ...(profile.experiences.length > 0
      ? [`Votre expérience chez ${profile.experiences[0]?.company ?? ''} est un argument concret.`]
      : []),
  ];
  const gaps = gapSkills.map((k) => `${k} est mentionné dans l'offre mais absent de votre profil.`);

  const summary =
    score >= 75
      ? `Profil très aligné avec le poste de ${application.job_title} chez ${application.company}.`
      : score >= 55
        ? `Profil cohérent avec le poste de ${application.job_title}, avec quelques manques à préparer.`
        : `Le poste de ${application.job_title} s'éloigne de votre profil actuel : préparez bien vos arguments.`;

  return {
    score,
    summary,
    strengths:
      strengths.length > 0
        ? strengths
        : ['Votre motivation pour le secteur est un point de départ.'],
    gaps: gaps.length > 0 ? gaps : ["Aucun manque technique évident d'après le texte de l'offre."],
    likely_questions: [
      `Pourquoi voulez-vous rejoindre ${application.company} ?`,
      'Racontez-moi un projet dont vous êtes fier.',
      ...gapSkills
        .slice(0, 2)
        .map((k) => `Comment aborderiez-vous ${k}, que vous n'avez pas encore pratiqué ?`),
      ...strengthsSkills
        .slice(0, 1)
        .map((k) => `Quel est le problème le plus difficile que vous avez résolu avec ${k} ?`),
    ],
    advice: [
      'Préparez deux histoires STAR chiffrées tirées de votre mémoire de carrière.',
      ...(gapSkills[0]
        ? [`Montrez que vous vous formez à ${gapSkills[0]} : un tutoriel suivi, un petit projet.`]
        : []),
      `Renseignez-vous sur les produits de ${application.company} et citez-en un.`,
    ],
    skills: offerSkills(required, offer, owned),
    analyzed_at: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// Extraction d'histoires STAR
// ---------------------------------------------------------------------------

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Tire de 0 à 3 histoires STAR d'une note. Les notes trop courtes n'en donnent
 * aucune ; les longues en donnent davantage. Les phrases sont réparties dans
 * l'ordre Situation, Tâche, Action, Résultat.
 */
export function extractStories(
  note: Note,
): Omit<CareerStory, 'id' | 'created_at' | 'updated_at'>[] {
  const all = sentences(note.content);
  const length = note.content.trim().length;
  const count = length < 80 || all.length < 2 ? 0 : length < 400 ? 1 : length < 900 ? 2 : 3;
  if (count === 0) return [];

  const chunkSize = Math.ceil(all.length / count);
  const skills = Array.from(
    new Set([...note.tags.map(capitalize), ...keywordsIn(note.content)]),
  ).slice(0, 5);

  return Array.from({ length: count }, (_, i) => {
    const part = all.slice(i * chunkSize, (i + 1) * chunkSize);
    const pick = (ratio: number) =>
      part[Math.min(part.length - 1, Math.floor(part.length * ratio))] ?? '';
    return {
      title: count === 1 ? note.title : `${note.title} (${i + 1}/${count})`,
      situation: pick(0) || note.title,
      task: part.length > 2 ? pick(0.3) : `Prendre en charge : ${note.title.toLowerCase()}.`,
      action: part.length > 1 ? pick(0.6) : 'Actions détaillées dans la note source.',
      result: part.length > 1 ? pick(0.99) : 'Résultat à préciser avec un chiffre.',
      skills,
      source_note_id: note.id,
    };
  });
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Simulations d'entretien
// ---------------------------------------------------------------------------

/**
 * Recruteur fictif choisi selon le type d'entretien (contrat, objet Interviewer).
 * Mêmes personnages que le backend (`hublot-core`, `interview/personas.rs`).
 */
export function interviewerFor(kind: MockKind, language: Language): Interviewer {
  const fr: Record<MockKind, Interviewer> = {
    hr: { name: 'Claire', role: 'Chargée de recrutement' },
    technical: { name: 'Thomas', role: 'Lead développeur' },
    mixed: { name: 'Nadia', role: "Responsable d'équipe" },
    annual_review: { name: 'Marc', role: 'Manager' },
    salary_negotiation: { name: 'Isabelle', role: 'Directrice des ressources humaines' },
  };
  const en: Record<MockKind, Interviewer> = {
    hr: { name: 'Claire', role: 'Recruiter' },
    technical: { name: 'Thomas', role: 'Lead developer' },
    mixed: { name: 'Nadia', role: 'Team manager' },
    annual_review: { name: 'Marc', role: 'Manager' },
    salary_negotiation: { name: 'Isabelle', role: 'HR director' },
  };
  return (language === 'en' ? en : fr)[kind];
}

interface QuestionContext {
  name: string;
  role: string;
  company: string | null;
  round: number;
}

type QuestionBank = Record<MockKind, ((c: QuestionContext) => string)[]>;

const QUESTIONS_FR: QuestionBank = {
  hr: [
    (c) => `Bonjour ${c.name}, pouvez-vous vous présenter en quelques minutes ?`,
    (c) =>
      c.company
        ? `Qu'est-ce qui vous attire chez ${c.company} ?`
        : 'Pourquoi ce poste vous attire-t-il ?',
    () => "Parlez-moi d'une situation difficile en équipe et de la façon dont vous l'avez gérée.",
    () => 'Quelle est la réussite professionnelle dont vous êtes le plus fier ?',
    () => 'Quels sont vos principaux axes de progression ?',
    () => 'Comment vous organisez-vous quand plusieurs urgences tombent en même temps ?',
    (c) => `Où vous voyez-vous dans trois ans, en tant que ${c.role} ?`,
    () => 'Racontez-moi un échec et ce que vous en avez appris.',
    () => 'Comment réagissez-vous face à une critique de votre travail ?',
    () => 'Quel environnement de travail vous permet de donner le meilleur de vous-même ?',
    () => 'Quelles sont vos prétentions salariales ?',
    () => 'Avez-vous des questions à me poser ?',
  ],
  technical: [
    (c) => `Bonjour ${c.name}, présentez-moi le projet technique dont vous êtes le plus fier.`,
    () => 'Comment concevriez-vous une API de réservation capable de tenir un pic de trafic ?',
    () => 'Racontez-moi un bug difficile que vous avez résolu, de la détection à la correction.',
    () => 'Comment garantissez-vous la qualité de votre code au quotidien ?',
    () => 'Expliquez-moi un choix technique que vous avez dû défendre.',
    () =>
      "Comment aborderiez-vous la migration d'une base de données sans interruption de service ?",
    () => 'Quelle est votre démarche face à une technologie que vous ne connaissez pas ?',
    () => "Comment mesurez-vous les performances d'une application ?",
    () => "Parlez-moi d'une revue de code qui vous a fait progresser.",
    () => 'Comment sécuriseriez-vous une API exposée sur Internet ?',
    () => 'Quel compromis entre rapidité de livraison et dette technique avez-vous déjà fait ?',
    () => 'Avez-vous des questions sur notre stack ou notre organisation ?',
  ],
  mixed: [
    (c) => `Bonjour ${c.name}, présentez-vous et dites-moi ce qui vous amène ici.`,
    () => 'Quel projet illustre le mieux votre façon de travailler ?',
    () => 'Comment expliqueriez-vous un sujet technique à une personne non technique ?',
    () => "Racontez-moi un désaccord avec un collègue et comment il s'est résolu.",
    () => 'Comment priorisez-vous vos tâches sur une semaine chargée ?',
    () => 'Quelle compétence travaillez-vous en ce moment ?',
    (c) =>
      c.company
        ? `Que pourriez-vous apporter à ${c.company} dès les premiers mois ?`
        : 'Que pourriez-vous apporter dès les premiers mois ?',
    () => 'Racontez-moi une erreur et ce que vous avez changé ensuite.',
    () => 'Comment vous tenez-vous à jour dans votre domaine ?',
    () => 'Quel type de manager vous fait progresser ?',
    () => "Qu'est-ce qui vous ferait quitter un poste ?",
    () => 'Avez-vous des questions pour moi ?',
  ],
  annual_review: [
    (c) => `Bonjour ${c.name}, quel bilan faites-vous de votre année ?`,
    () => "Quelle réalisation de l'année vous rend le plus fier ?",
    () => "Quels objectifs n'avez-vous pas atteints, et pourquoi ?",
    () => 'Quelles compétences avez-vous développées cette année ?',
    () => "Comment évaluez-vous votre collaboration avec l'équipe ?",
    () => "De quoi auriez-vous besoin pour progresser l'an prochain ?",
    () => "Quels objectifs proposez-vous pour l'année à venir ?",
    () => "Comment voyez-vous votre évolution dans l'entreprise ?",
    () => 'Quelle formation vous serait utile ?',
    () => "Qu'aimeriez-vous changer dans votre façon de travailler ?",
    () => 'Comment pourrais-je mieux vous accompagner ?',
    () => 'Souhaitez-vous ajouter quelque chose à ce bilan ?',
  ],
  salary_negotiation: [
    (c) => `Bonjour ${c.name}, vous avez souhaité parler de votre rémunération. Je vous écoute.`,
    () => 'Sur quels éléments concrets appuyez-vous votre demande ?',
    () => 'Quel montant avez-vous en tête, précisément ?',
    () => 'Notre budget est contraint cette année. Que me répondez-vous ?',
    () => "Quelle valeur avez-vous apportée à l'équipe ces derniers mois ?",
    () => "Si l'augmentation n'est pas possible tout de suite, que pourriez-vous accepter ?",
    () => 'Comment vous situez-vous par rapport au marché ?',
    () => 'Quels engagements êtes-vous prêt à prendre en contrepartie ?',
    () => 'Que se passe-t-il si je refuse ?',
    () => 'Quels avantages hors salaire comptent pour vous ?',
    () => 'Pouvez-vous résumer votre demande en une phrase ?',
    () => 'Avez-vous autre chose à ajouter avant que je vous réponde ?',
  ],
};

const QUESTIONS_EN: QuestionBank = {
  hr: [
    (c) => `Hello ${c.name}, could you introduce yourself in a few minutes?`,
    (c) =>
      c.company ? `What attracts you to ${c.company}?` : 'Why does this position appeal to you?',
    () => 'Tell me about a difficult team situation and how you handled it.',
    () => 'What professional achievement are you most proud of?',
    () => 'What are your main areas for improvement?',
    () => 'How do you organise yourself when several urgent tasks come up at once?',
    (c) => `Where do you see yourself in three years as a ${c.role}?`,
    () => 'Tell me about a failure and what you learned from it.',
    () => 'How do you react to criticism of your work?',
    () => 'What work environment brings out the best in you?',
    () => 'What are your salary expectations?',
    () => 'Do you have any questions for me?',
  ],
  technical: [
    (c) => `Hello ${c.name}, tell me about the technical project you are most proud of.`,
    () => 'How would you design a booking API that can handle a traffic spike?',
    () => 'Tell me about a hard bug you fixed, from detection to resolution.',
    () => 'How do you ensure the quality of your code day to day?',
    () => 'Describe a technical decision you had to defend.',
    () => 'How would you migrate a database with zero downtime?',
    () => 'How do you approach a technology you do not know yet?',
    () => 'How do you measure the performance of an application?',
    () => 'Tell me about a code review that helped you grow.',
    () => 'How would you secure an API exposed to the Internet?',
    () => 'What trade-off between delivery speed and technical debt have you made?',
    () => 'Do you have questions about our stack or our team?',
  ],
  mixed: [
    (c) => `Hello ${c.name}, introduce yourself and tell me what brings you here.`,
    () => 'Which project best illustrates the way you work?',
    () => 'How would you explain a technical topic to a non-technical person?',
    () => 'Tell me about a disagreement with a colleague and how it was resolved.',
    () => 'How do you prioritise your tasks during a busy week?',
    () => 'Which skill are you working on right now?',
    (c) =>
      c.company
        ? `What could you bring to ${c.company} in your first months?`
        : 'What could you bring in your first months?',
    () => 'Tell me about a mistake and what you changed afterwards.',
    () => 'How do you keep up to date in your field?',
    () => 'What kind of manager helps you grow?',
    () => 'What would make you leave a job?',
    () => 'Do you have any questions for me?',
  ],
  annual_review: [
    (c) => `Hello ${c.name}, how would you sum up your year?`,
    () => 'Which achievement this year makes you most proud?',
    () => 'Which goals did you miss, and why?',
    () => 'Which skills did you develop this year?',
    () => 'How do you assess your collaboration with the team?',
    () => 'What would you need to grow next year?',
    () => 'Which goals do you suggest for next year?',
    () => 'How do you see your career evolving here?',
    () => 'Which training would be useful to you?',
    () => 'What would you like to change in the way you work?',
    () => 'How could I support you better?',
    () => 'Is there anything you would like to add?',
  ],
  salary_negotiation: [
    (c) => `Hello ${c.name}, you wanted to discuss your pay. I am listening.`,
    () => 'What concrete facts support your request?',
    () => 'What exact amount do you have in mind?',
    () => 'Our budget is tight this year. What is your answer to that?',
    () => 'What value have you brought to the team in recent months?',
    () => 'If a raise is not possible right now, what could you accept?',
    () => 'How do you compare yourself to the market?',
    () => 'What commitments are you ready to make in return?',
    () => 'What happens if I say no?',
    () => 'Which non-salary benefits matter to you?',
    () => 'Can you sum up your request in one sentence?',
    () => 'Anything else before I answer?',
  ],
};

const FOLLOW_UP = {
  fr: 'Pouvez-vous préciser avec un exemple concret : quelle était la situation, et quel a été le résultat ?',
  en: 'Could you be more specific with a concrete example: what was the situation, and what was the result?',
};

/** Question numéro `index` (déterministe) pour un entretien donné. */
export function questionFor(
  kind: MockKind,
  language: Language,
  index: number,
  context: QuestionContext,
): string {
  const bank = (language === 'en' ? QUESTIONS_EN : QUESTIONS_FR)[kind];
  const question = bank[index % bank.length] ?? bank[0];
  return question ? question(context) : '';
}

/**
 * Question suivante : une relance si la réponse précédente est trop courte
 * (hors difficulté accessible), sinon une question sur une compétence visée, ou
 * la question suivante de la banque.
 */
export function nextQuestion(
  { kind, language, difficulty, focus_skills }: MockInterview,
  nextIndex: number,
  previousAnswer: string,
  alreadyFollowedUp: boolean,
  context: QuestionContext,
): string {
  const tooShort = previousAnswer.trim().length < 60;
  if (tooShort && difficulty !== 'easy' && !alreadyFollowedUp) return FOLLOW_UP[language];
  return (
    focusQuestion(focus_skills, language, nextIndex) ??
    questionFor(kind, language, nextIndex, context)
  );
}

/** Vrai si le texte est la relance générique (utile pour ne pas relancer deux fois). */
export function isFollowUp(question: string): boolean {
  return question === FOLLOW_UP.fr || question === FOLLOW_UP.en;
}

/** Transcription simulée d'une réponse orale (le mode démo n'a pas de reconnaissance vocale). */
export function demoTranscript(durationMs: number | null, language: Language): string {
  const seconds = durationMs ? Math.max(1, Math.round(durationMs / 1000)) : null;
  if (language === 'en') {
    return `Spoken answer${seconds ? ` of ${seconds} second${seconds > 1 ? 's' : ''}` : ''} (transcript simulated in demo mode). I described the situation, my role, the actions I took and a measurable result.`;
  }
  return `Réponse orale${seconds ? ` de ${seconds} seconde${seconds > 1 ? 's' : ''}` : ''} (transcription simulée en mode démo). J'ai décrit la situation, mon rôle, les actions menées et un résultat chiffré.`;
}

// ---------------------------------------------------------------------------
// Évaluation
// ---------------------------------------------------------------------------

function answerQuality(answer: string): number {
  const text = answer.trim();
  if (!text) return 20;
  let score = 40 + Math.min(30, Math.floor(text.length / 25));
  if (/\d/.test(text)) score += 8;
  if (/r[ée]sultat|result|gagn|r[ée]duit|augment|improv|reduc/i.test(text)) score += 7;
  if (/\bj['']ai\b|\bI\b|\bje\b/i.test(text)) score += 5;
  if (/situation|contexte|context|t[âa]che|task|action/i.test(text)) score += 5;
  return clamp(score, 15, 95);
}

const CRITERION_OFFSET: Record<CriterionKey, number> = {
  structure: -5,
  relevance: 4,
  concrete_examples: -2,
  clarity: 6,
  technical_depth: -4,
  motivation_fit: 2,
  negotiation: -3,
};

const CRITERION_COMMENTS: Record<CriterionKey, [string, string]> = {
  structure: [
    'Vos réponses suivent bien la trame situation, tâche, action, résultat.',
    'Structurez davantage : situation, tâche, action, puis résultat.',
  ],
  relevance: [
    'Vos réponses restent centrées sur la question.',
    'Revenez plus vite au cœur de la question.',
  ],
  concrete_examples: [
    'Vos exemples sont concrets et chiffrés.',
    'Appuyez-vous sur des exemples précis, avec des chiffres.',
  ],
  clarity: ['Discours clair et posé.', 'Raccourcissez vos phrases pour gagner en clarté.'],
  technical_depth: [
    'Bonne maîtrise technique, explications précises.',
    'Allez plus loin dans le détail technique de vos choix.',
  ],
  motivation_fit: [
    'Votre motivation pour le poste est convaincante.',
    "Reliez davantage votre motivation au poste et à l'entreprise.",
  ],
  negotiation: [
    'Vous défendez votre demande avec des arguments solides.',
    'Annoncez un montant précis et justifiez-le par des faits.',
  ],
};

function verdictFor(score: number): string {
  if (score >= 80) return "Prêt pour l'entretien";
  if (score >= 65) return 'Prêt, avec quelques ajustements';
  if (score >= 50) return 'Des bases solides, à consolider';
  return "À retravailler avant l'entretien";
}

function betterAnswerFor(question: string): string {
  return (
    `Pour « ${question} », ouvrez sur la situation en une phrase, précisez votre rôle, ` +
    'détaillez deux actions que vous avez menées vous-même, puis terminez par un résultat chiffré ' +
    'et ce que vous en avez appris.'
  );
}

/**
 * Évaluation déterministe d'un entretien. `overall_score` est la moyenne des
 * critères, comme le contrat l'exige du backend.
 */
export function evaluate(
  { kind, language, focus_skills }: MockInterview,
  turns: Turn[],
): Evaluation {
  const answered = turns.filter((t) => t.answer_transcript !== null);
  const qualities = answered.map((t) => answerQuality(t.answer_transcript ?? ''));
  const base = qualities.length > 0 ? qualities.reduce((a, b) => a + b, 0) / qualities.length : 30;

  const criteria: EvaluationCriterion[] = CRITERIA_BY_KIND[kind].map((key) => {
    const score = Math.round(clamp(base + CRITERION_OFFSET[key], 0, 100));
    const [good, bad] = CRITERION_COMMENTS[key];
    return { key, label: criterionLabels[key], score, comment: score >= 65 ? good : bad };
  });
  const overall = Math.round(criteria.reduce((a, c) => a + c.score, 0) / criteria.length);

  const best = [...criteria].sort((a, b) => b.score - a.score);
  const worst = [...best].reverse();

  return {
    overall_score: overall,
    verdict: verdictFor(overall),
    criteria,
    per_question: answered.map((turn, i) => {
      const score = qualities[i] ?? 30;
      const transcript = turn.answer_transcript ?? '';
      return {
        index: turn.index,
        question: turn.question_text,
        answer_summary: transcript.length > 160 ? `${transcript.slice(0, 157)}…` : transcript,
        score,
        feedback:
          score >= 70
            ? 'Réponse convaincante : le résultat est clair et vous montrez votre rôle.'
            : 'Réponse trop générale : ajoutez un exemple précis et un résultat mesurable.',
        better_answer: betterAnswerFor(turn.question_text),
      };
    }),
    // Les forces reprennent toujours le commentaire positif, les axes le conseil.
    strengths: best.slice(0, 2).map((c) => `${c.label} : ${CRITERION_COMMENTS[c.key][0]}`),
    improvements: worst.slice(0, 2).map((c) => `${c.label} : ${CRITERION_COMMENTS[c.key][1]}`),
    next_steps: [
      'Relisez la réponse suggérée de votre question la moins bien notée et répétez-la à voix haute.',
      'Ajoutez une réalisation chiffrée à votre mémoire de carrière.',
      hash(kind) % 2 === 0
        ? "Refaites un entretien du même type d'ici deux jours pour mesurer votre progression."
        : 'Essayez la difficulté supérieure lors de votre prochain entraînement.',
    ],
    skills: scoreSkills(
      focus_skills,
      language,
      answered.map(({ index }, i) => ({ index, score: qualities[i] ?? 30 })),
    ),
  };
}
