/**
 * Listes ordonnées des valeurs d'énumération du contrat, pour itérer
 * (colonnes du kanban, options des formulaires, filtres).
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
  NoteKind,
  RealInterviewKind,
  RealInterviewOutcome,
  RemotePolicy,
  Situation,
  SkillStatus,
} from '../api/types';

export const SITUATIONS: readonly Situation[] = [
  'student',
  'job_seeking',
  'employed',
  'career_change',
];
export const CONTRACT_TYPES: readonly ContractType[] = [
  'cdi',
  'cdd',
  'internship',
  'apprenticeship',
  'freelance',
  'other',
];
export const JOB_SITES: readonly JobSite[] = [
  'linkedin',
  'hellowork',
  'welcome_to_the_jungle',
  'cadremploi',
  'jobteaser',
  'free_work',
  'public_service',
  'eures',
  'la_bonne_alternance',
  'company_site',
  'other',
];
export const EXPERIENCE_LEVELS: readonly ExperienceLevel[] = [
  'none',
  'junior',
  'intermediate',
  'senior',
];
export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  'wishlist',
  'applied',
  'interview',
  'offer',
  'rejected',
  'accepted',
];
/** Candidatures en cours : seules leurs annonces sont lues et comptées dans le suivi. */
export const OPEN_STATUSES: readonly ApplicationStatus[] = [
  'wishlist',
  'applied',
  'interview',
  'offer',
];
export const APPLICATION_SOURCES: readonly ApplicationSource[] = [
  'linkedin',
  'indeed',
  'welcome_to_the_jungle',
  'company_site',
  'referral',
  'other',
];
export const REMOTE_POLICIES: readonly RemotePolicy[] = ['onsite', 'hybrid', 'remote'];
export const APPLICATION_SORTS: readonly ApplicationSort[] = [
  'updated_desc',
  'created_desc',
  'applied_desc',
  'follow_up_asc',
  'score_desc',
  'company_asc',
];
export const FOLLOW_UP_FILTERS: readonly FollowUpFilter[] = ['due', 'planned', 'none'];
export const NOTE_KINDS: readonly NoteKind[] = [
  'work_journal',
  'interview_prep',
  'application',
  'general',
];
export const REAL_INTERVIEW_KINDS: readonly RealInterviewKind[] = [
  'hr',
  'technical',
  'manager',
  'case_study',
  'other',
];
export const REAL_INTERVIEW_OUTCOMES: readonly RealInterviewOutcome[] = [
  'pending',
  'next_round',
  'rejected',
  'offer',
];
export const MOCK_KINDS: readonly MockKind[] = [
  'hr',
  'technical',
  'mixed',
  'annual_review',
  'salary_negotiation',
];
export const MOCK_DIFFICULTIES: readonly MockDifficulty[] = ['easy', 'standard', 'hard'];
export const LANGUAGES: readonly Language[] = ['fr', 'en'];
export const SKILL_STATUSES: readonly SkillStatus[] = [
  'to_learn',
  'learning',
  'acquired',
  'ignored',
];
export const CERTIFICATION_STATUSES: readonly CertificationStatus[] = [
  'suggested',
  'planned',
  'passed',
  'dismissed',
];
export const MESSAGE_KINDS: readonly MessageKind[] = ['cover_letter', 'follow_up', 'thank_you'];

/** Distances autour d'une commune, en kilomètres. Zéro : la commune seulement. */
export const RADII_KM = [0, 10, 20, 30, 50, 100] as const;
export const DEFAULT_RADIUS_KM = 30;

/** Critères évalués selon le type d'entretien (contrat, objet Evaluation). */
export const CRITERIA_BY_KIND: Record<MockKind, readonly CriterionKey[]> = {
  hr: ['structure', 'relevance', 'concrete_examples', 'clarity', 'motivation_fit'],
  technical: ['structure', 'relevance', 'concrete_examples', 'clarity', 'technical_depth'],
  mixed: [
    'structure',
    'relevance',
    'concrete_examples',
    'clarity',
    'technical_depth',
    'motivation_fit',
  ],
  annual_review: ['structure', 'concrete_examples', 'clarity', 'relevance'],
  salary_negotiation: ['clarity', 'relevance', 'negotiation', 'concrete_examples'],
};

/** Garde de type générique : vrai si `value` appartient à la liste. */
export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}
