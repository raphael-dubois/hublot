/**
 * Libellés français des énumérations du contrat. Les textes affichés restent
 * séparés de la logique : aucun composant n'écrit un libellé d'énumération en dur.
 * Les formulations évitent l'accord en genre (voir DESIGN.md, section 8).
 */
import type {
  ApplicationSort,
  ApplicationSource,
  ApplicationStatus,
  CertificationStatus,
  ContractType,
  CriterionKey,
  ExperienceLevel,
  FollowUpFilter,
  JobSite,
  Language,
  MessageKind,
  MockDifficulty,
  MockKind,
  MockStatus,
  NoteKind,
  RealInterviewKind,
  RealInterviewOutcome,
  RemotePolicy,
  Situation,
  SkillImportance,
  SkillStatus,
} from '../api/types';
import type { OrbState } from '../motion/orb/types';

export const situationLabels: Record<Situation, string> = {
  student: 'En études',
  job_seeking: "En recherche d'emploi",
  employed: 'En poste',
  career_change: 'En reconversion',
};

/** Phrase à la première personne, utilisée dans l'onboarding. */
export const situationDescriptions: Record<Situation, string> = {
  student: 'Je fais mes études et je cherche un stage, une alternance ou un premier poste.',
  job_seeking: 'Je cherche un emploi et je veux suivre mes candidatures.',
  employed: 'Je suis en poste et je veux garder la trace de mes réussites.',
  career_change: 'Je change de métier et je prépare la suite.',
};

export const contractTypeLabels: Record<ContractType, string> = {
  cdi: 'CDI',
  cdd: 'CDD',
  internship: 'Stage',
  apprenticeship: 'Alternance',
  freelance: 'Freelance',
  other: 'Autre',
};

/** Sites où Hublot cherche des offres. */
export const jobSiteLabels: Record<JobSite, string> = {
  linkedin: 'LinkedIn',
  hellowork: 'HelloWork',
  welcome_to_the_jungle: 'Welcome to the Jungle',
  cadremploi: 'Cadremploi',
  jobteaser: 'JobTeaser',
  free_work: 'Free-Work',
  public_service: 'Choisir le service public',
  eures: 'EURES',
  la_bonne_alternance: 'La bonne alternance',
  company_site: 'Sites des employeurs',
  other: 'Autres sites',
};

/** Distance autour d'une commune, dans la liste du champ « Lieu ». */
export const radiusLabel = (km: number) => (km === 0 ? 'Dans la ville' : `${km} km`);

export const experienceLevelLabels: Record<ExperienceLevel, string> = {
  none: 'Sans expérience',
  junior: 'Junior',
  intermediate: 'Intermédiaire',
  senior: 'Senior',
};

export const applicationStatusLabels: Record<ApplicationStatus, string> = {
  wishlist: 'À postuler',
  applied: 'Envoyée',
  interview: 'Entretien',
  offer: 'Offre',
  rejected: 'Sans suite',
  accepted: 'Acceptée',
};

/** Titres des colonnes du kanban (au pluriel quand c'est naturel). */
export const applicationColumnLabels: Record<ApplicationStatus, string> = {
  wishlist: 'À postuler',
  applied: 'Envoyées',
  interview: 'En entretien',
  offer: 'Offres reçues',
  rejected: 'Sans suite',
  accepted: 'Acceptées',
};

export const applicationSourceLabels: Record<ApplicationSource, string> = {
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
  welcome_to_the_jungle: 'Welcome to the Jungle',
  company_site: "Site de l'entreprise",
  referral: 'Recommandation',
  other: 'Autre',
};

/** Niveaux de compatibilité du bilan de la recherche. */
export const scoreLevelLabels: Record<'high' | 'medium' | 'low', string> = {
  high: '70 et plus',
  medium: '40 à 69',
  low: 'Moins de 40',
};

export const remotePolicyLabels: Record<RemotePolicy, string> = {
  onsite: 'Sur site',
  hybrid: 'Hybride',
  remote: 'Télétravail complet',
};

/** Critères de tri, lus après « Tri : ». */
export const applicationSortLabels: Record<ApplicationSort, string> = {
  updated_desc: 'mise à jour',
  created_desc: 'ajout',
  applied_desc: 'envoi',
  follow_up_asc: 'relance',
  score_desc: 'compatibilité',
  company_asc: 'entreprise',
};

export const followUpFilterLabels: Record<FollowUpFilter, string> = {
  due: 'À faire',
  planned: 'Prévue',
  none: 'Aucune',
};

export const noteKindLabels: Record<NoteKind, string> = {
  work_journal: 'Journal de bord',
  interview_prep: "Préparation d'entretien",
  application: 'Candidature',
  general: 'Note libre',
};

export const realInterviewKindLabels: Record<RealInterviewKind, string> = {
  hr: 'RH',
  technical: 'Technique',
  manager: 'Manager',
  case_study: 'Étude de cas',
  other: 'Autre',
};

export const realInterviewOutcomeLabels: Record<RealInterviewOutcome, string> = {
  pending: 'En attente',
  next_round: 'Tour suivant',
  rejected: 'Sans suite',
  offer: 'Offre',
};

export const mockKindLabels: Record<MockKind, string> = {
  hr: 'Entretien RH',
  technical: 'Entretien technique',
  mixed: 'Entretien mixte',
  annual_review: 'Entretien annuel',
  salary_negotiation: 'Négociation de salaire',
};

export const mockKindDescriptions: Record<MockKind, string> = {
  hr: "Motivation, parcours, savoir-être : les questions d'un premier échange.",
  technical: "Vos compétences mises à l'épreuve par un lead développeur.",
  mixed: 'Un peu des deux, comme dans la plupart des entretiens réels.',
  annual_review: "Faire le bilan de l'année avec votre manager.",
  salary_negotiation: 'Défendre une augmentation ou une offre face à la direction RH.',
};

export const mockDifficultyLabels: Record<MockDifficulty, string> = {
  easy: 'Accessible',
  standard: 'Standard',
  hard: 'Exigeant',
};

export const mockDifficultyDescriptions: Record<MockDifficulty, string> = {
  easy: 'Recruteur bienveillant ; vous pouvez recommencer une réponse.',
  standard: "Le rythme d'un entretien réel.",
  hard: 'Relances fréquentes et questions déstabilisantes.',
};

export const mockStatusLabels: Record<MockStatus, string> = {
  in_progress: 'En cours',
  completed: 'Terminé',
  abandoned: 'Abandonné',
};

export const languageLabels: Record<Language, string> = {
  fr: 'Français',
  en: 'Anglais',
};

export const skillStatusLabels: Record<SkillStatus, string> = {
  to_learn: 'À développer',
  learning: 'En cours',
  acquired: 'Acquise',
  ignored: 'Écartée',
};

export const skillImportanceLabels: Record<SkillImportance, string> = {
  required: 'Exigée',
  nice_to_have: 'Un plus',
};

export const certificationStatusLabels: Record<CertificationStatus, string> = {
  suggested: 'Conseillée',
  planned: 'Prévue',
  passed: 'Obtenue',
  dismissed: 'Écartée',
};

/** Titres des groupes de certifications. */
export const certificationGroupLabels: Record<CertificationStatus, string> = {
  suggested: 'Conseillées',
  planned: 'Prévues',
  passed: 'Obtenues',
  dismissed: 'Écartées',
};

export const messageKindLabels: Record<MessageKind, string> = {
  cover_letter: 'Lettre de motivation',
  follow_up: 'Relance',
  thank_you: 'Remerciement',
};

/** Libellés de secours des critères (le backend fournit normalement `label`). */
export const criterionLabels: Record<CriterionKey, string> = {
  structure: 'Structure (méthode STAR)',
  relevance: 'Pertinence',
  concrete_examples: 'Exemples concrets',
  clarity: 'Clarté',
  technical_depth: 'Profondeur technique',
  motivation_fit: 'Motivation et adéquation',
  negotiation: 'Négociation',
};

/** Ce qui marche le mieux, d'après le bilan de la recherche (« … : la recommandation »). */
export const applicationSourceInSentence: Record<ApplicationSource, string> = {
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
  welcome_to_the_jungle: 'Welcome to the Jungle',
  company_site: "le site de l'entreprise",
  referral: 'la recommandation',
  other: 'vos autres sources',
};

export const contractTypeInSentence: Record<ContractType, string> = {
  cdi: 'les CDI',
  cdd: 'les CDD',
  internship: 'les stages',
  apprenticeship: "l'alternance",
  freelance: 'le freelance',
  other: 'les autres contrats',
};

export const scoreLevelInSentence: Record<'high' | 'medium' | 'low', string> = {
  high: 'les annonces très compatibles',
  medium: 'les annonces moyennement compatibles',
  low: 'les annonces peu compatibles',
};

/** Types d'entretien réel tels qu'on les écrit en milieu de phrase (« 1er tour RH »). */
export const realInterviewKindInSentence: Record<RealInterviewKind, string> = {
  hr: 'RH',
  technical: 'technique',
  manager: 'avec un manager',
  case_study: 'étude de cas',
  other: 'autre format',
};

/** Types de simulation en milieu de phrase (« Bilan : entretien RH »). */
export const mockKindInSentence: Record<MockKind, string> = {
  hr: 'entretien RH',
  technical: 'entretien technique',
  mixed: 'entretien mixte',
  annual_review: 'entretien annuel',
  salary_negotiation: 'négociation de salaire',
};

/** États de l'orbe animée (Studio). L'entretien annonce ses propres phrases (« Claire parle »). */
export const orbStateLabels: Record<OrbState, string> = {
  idle: 'Repos',
  speaking: 'Parle',
  listening: 'Écoute',
  thinking: 'Réfléchit',
  done: 'Terminé',
  error: 'Erreur',
};
