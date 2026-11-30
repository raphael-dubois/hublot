/**
 * Listes ordonnées des valeurs d'énumération du contrat, pour itérer
 * (colonnes du kanban, options des formulaires, filtres).
 */
import type {
  ApplicationSource,
  ApplicationStatus,
  ContractType,
  CriterionKey,
  ExperienceLevel,
  Language,
  MockDifficulty,
  MockKind,
  NoteKind,
  RealInterviewKind,
  RealInterviewOutcome,
  RemotePolicy,
  Situation,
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
export const APPLICATION_SOURCES: readonly ApplicationSource[] = [
  'linkedin',
  'indeed',
  'welcome_to_the_jungle',
  'company_site',
  'referral',
  'other',
];
export const REMOTE_POLICIES: readonly RemotePolicy[] = ['onsite', 'hybrid', 'remote'];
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
