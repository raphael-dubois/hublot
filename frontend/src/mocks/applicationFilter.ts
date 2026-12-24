/**
 * Filtres, tris et facettes des candidatures du backend simulé (contrat,
 * section 4.5). Les règles sont celles du backend (`hublot-core`,
 * `domain/application_filter.rs`), erreurs comprises.
 */
import type {
  Application,
  ApplicationFacets,
  ApplicationSort,
  ApplicationSummary,
  FollowUpFilter,
} from '../api/types';
import {
  APPLICATION_SORTS,
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CONTRACT_TYPES,
  FOLLOW_UP_FILTERS,
  isOneOf,
  REMOTE_POLICIES,
} from '../lib/enums';
import { isDay } from '../lib/dates';
import { todayIso } from './time';
import type { Details } from './toolkit';
import { searchable } from './validation';

const INVALID = 'Valeur invalide.';
const SEARCH_MAX = 200;
const MAX_SKILL_FACETS = 30;

const CHOICES = {
  status: APPLICATION_STATUSES,
  contract_type: [...CONTRACT_TYPES, 'none'],
  source: [...APPLICATION_SOURCES, 'none'],
  remote_policy: [...REMOTE_POLICIES, 'none'],
} satisfies Record<string, readonly string[]>;
type ChoiceName = keyof typeof CHOICES;
const CHOICE_NAMES = Object.keys(CHOICES) as ChoiceName[];

export interface MockFilter extends Record<ChoiceName, string[]> {
  skill: string[];
  min_score?: number;
  applied_from?: string;
  applied_to?: string;
  follow_up?: FollowUpFilter;
  analysis_todo?: boolean;
  words: string[];
  sort: ApplicationSort;
}

/** Paramètres qu'un filtre enregistré peut contenir. */
export const FILTER_PARAMS: readonly string[] = [
  ...CHOICE_NAMES,
  'skill',
  'min_score',
  'applied_from',
  'applied_to',
  'follow_up',
  'analysis_todo',
  'q',
  'sort',
];

/** Lit les filtres d'une adresse. Comme le backend, s'arrête à la première erreur. */
export function parseFilter(params: URLSearchParams): { filter: MockFilter; error?: Details } {
  const filter: MockFilter = {
    status: [],
    contract_type: [],
    source: [],
    remote_policy: [],
    skill: [],
    words: [],
    sort: 'updated_desc',
  };
  for (const [name, raw] of params) {
    const value = raw.trim();
    if (!value) continue;
    const list = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    let valid = true;
    if (isOneOf(CHOICE_NAMES, name)) {
      valid = list.every((item) => isOneOf(CHOICES[name], item));
      filter[name] = list;
    } else if (name === 'skill') {
      filter.skill = list;
    } else if (name === 'min_score') {
      valid = /^\d+$/.test(value) && Number(value) <= 100;
      filter.min_score = Number(value);
    } else if (name === 'applied_from' || name === 'applied_to') {
      valid = isDay(value);
      filter[name] = value;
    } else if (name === 'follow_up') {
      if (isOneOf(FOLLOW_UP_FILTERS, value)) filter.follow_up = value;
      else valid = false;
    } else if (name === 'analysis_todo') {
      valid = value === 'true' || value === 'false';
      filter.analysis_todo = value === 'true';
    } else if (name === 'q') {
      valid = raw.length <= SEARCH_MAX;
      filter.words = searchable(value).split(/\s+/);
    } else if (name === 'sort') {
      if (isOneOf(APPLICATION_SORTS, value)) filter.sort = value;
      else valid = false;
    }
    if (!valid) return { filter, error: { [name]: INVALID } };
  }
  return { filter };
}

type Facet = ChoiceName | 'skill';

/** Vrai si la candidature respecte tous les filtres, sauf celui de `except`. */
export function matchesFilter(a: Application, filter: MockFilter, except?: Facet): boolean {
  const skills = a.match_analysis?.skills ?? [];
  const text = searchable([a.company, a.job_title, a.location, a.notes, a.offer_text].join(' '));
  return (
    CHOICE_NAMES.every(
      (name) =>
        name === except || filter[name].length === 0 || filter[name].includes(a[name] ?? 'none'),
    ) &&
    (except === 'skill' ||
      filter.skill.length === 0 ||
      skills.some((skill) => filter.skill.includes(skill.key))) &&
    (filter.min_score === undefined || (a.match_analysis?.score ?? -1) >= filter.min_score) &&
    (!filter.applied_from || (a.applied_at !== null && a.applied_at >= filter.applied_from)) &&
    (!filter.applied_to || (a.applied_at !== null && a.applied_at <= filter.applied_to)) &&
    (!filter.follow_up || followUpMatches(a, filter.follow_up)) &&
    (filter.analysis_todo === undefined || a.analysis_todo === filter.analysis_todo) &&
    filter.words.every((word) => text.includes(word))
  );
}

function followUpMatches(a: Application, followUp: FollowUpFilter): boolean {
  if (followUp === 'none') return a.follow_up_at === null;
  if (a.follow_up_at === null) return false;
  return followUp === 'planned' || (a.status === 'applied' && a.follow_up_at <= todayIso());
}

/** Trie comme le backend : valeurs vides en dernier, puis dernières modifiées d'abord. */
export function sortApplications<T extends Application>(items: T[], sort: ApplicationSort): T[] {
  const compare = <V extends string | number>(a: V | null, b: V | null, direction: 1 | -1) => {
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a < b ? -1 : 1) * direction;
  };
  const by: Record<ApplicationSort, (a: Application, b: Application) => number> = {
    updated_desc: () => 0,
    created_desc: (a, b) => compare(a.created_at, b.created_at, -1),
    applied_desc: (a, b) => compare(a.applied_at, b.applied_at, -1),
    follow_up_asc: (a, b) => compare(a.follow_up_at, b.follow_up_at, 1),
    score_desc: (a, b) => compare(scoreOf(a), scoreOf(b), -1),
    company_asc: (a, b) => compare(searchable(a.company), searchable(b.company), 1),
  };
  return [...items].sort(
    (a, b) => by[sort](a, b) || compare(a.updated_at, b.updated_at, -1) || compare(a.id, b.id, 1),
  );
}

const scoreOf = (a: Application) => a.match_analysis?.score ?? null;

/** Candidature sans ses textes longs (`view=summary`). */
export function toSummary(application: Application): ApplicationSummary {
  const { offer_url: _url, offer_text, notes: _notes, match_analysis, ...light } = application;
  return { ...light, score: match_analysis?.score ?? null, has_offer_text: offer_text !== null };
}

/** Nombre de candidatures derrière chaque choix ; une facette ignore son propre filtre. */
export function facetsOf(applications: Application[], filter: MockFilter): ApplicationFacets {
  const count = (name: ChoiceName) => {
    const counts = Object.fromEntries(CHOICES[name].map((value) => [value, 0]));
    for (const a of applications)
      if (matchesFilter(a, filter, name)) counts[a[name] ?? 'none']! += 1;
    return counts;
  };
  const skills = new Map<string, { count: number; names: Map<string, number> }>();
  for (const a of applications) {
    if (!matchesFilter(a, filter, 'skill')) continue;
    for (const { key, name } of a.match_analysis?.skills ?? []) {
      const skill = skills.get(key) ?? { count: 0, names: new Map<string, number>() };
      skill.count += 1;
      skill.names.set(name, (skill.names.get(name) ?? 0) + 1);
      skills.set(key, skill);
    }
  }
  return {
    status: count('status'),
    contract_type: count('contract_type'),
    source: count('source'),
    remote_policy: count('remote_policy'),
    skills: [...skills]
      .map(([key, { count: total, names }]) => ({
        key,
        // Selon les annonces, une compétence a plusieurs noms : le plus courant l'emporte.
        name: [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? key,
        count: total,
      }))
      .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
      .filter((skill, i) => i < MAX_SKILL_FACETS || filter.skill.includes(skill.key)),
  } as ApplicationFacets;
}
