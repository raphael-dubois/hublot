/**
 * Filtres des candidatures, tels qu'ils vivent dans l'adresse de la page.
 *
 * La lecture est tolérante : une valeur inconnue est ignorée. L'écriture suit
 * toujours le même ordre, et sert à la fois à l'adresse, à l'API, au cache et
 * aux filtres enregistrés : deux filtres égaux s'écrivent donc pareil.
 */
import type { ApplicationSort, FollowUpFilter } from '../../api/types';
import { formatDate, isDay } from '../../lib/dates';
import {
  APPLICATION_SORTS,
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CONTRACT_TYPES,
  FOLLOW_UP_FILTERS,
  isOneOf,
  REMOTE_POLICIES,
} from '../../lib/enums';
import {
  applicationSourceLabels,
  applicationStatusLabels,
  contractTypeLabels,
  remotePolicyLabels,
} from '../../lib/labels';

/** Longueur maximale d'une recherche, celle de l'API. */
export const SEARCH_MAX = 200;
const DEFAULT_SORT: ApplicationSort = 'updated_desc';

/** Critères où l'on choisit parmi une énumération. `none` : non renseigné. */
export const CHOICES = {
  status: APPLICATION_STATUSES,
  contract_type: [...CONTRACT_TYPES, 'none'],
  remote_policy: [...REMOTE_POLICIES, 'none'],
  source: [...APPLICATION_SOURCES, 'none'],
} satisfies Record<string, readonly string[]>;
export type ChoiceName = keyof typeof CHOICES;
export const CHOICE_NAMES = Object.keys(CHOICES) as ChoiceName[];

export interface ApplicationFilter extends Record<ChoiceName, string[]> {
  /** Clés des compétences demandées. */
  skill: string[];
  min_score: number | null;
  /** Dates d'envoi, format `YYYY-MM-DD`. */
  applied_from: string | null;
  applied_to: string | null;
  follow_up: FollowUpFilter | null;
  analysis_todo: boolean | null;
  q: string;
  sort: ApplicationSort;
}

export const NO_FILTER: ApplicationFilter = {
  status: [],
  contract_type: [],
  remote_policy: [],
  source: [],
  skill: [],
  min_score: null,
  applied_from: null,
  applied_to: null,
  follow_up: null,
  analysis_todo: null,
  q: '',
  sort: DEFAULT_SORT,
};

/** Lit les filtres d'une adresse, ou d'un filtre enregistré. */
export function readFilter(params: URLSearchParams): ApplicationFilter {
  const text = (name: string) => params.get(name)?.trim() ?? '';
  const list = (name: string) =>
    text(name)
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  // Dans l'ordre d'affichage, sans doublon ni valeur inconnue.
  const choices = (name: ChoiceName, values: string[]) =>
    CHOICES[name].filter((value) => values.includes(value));
  const day = (name: string) => (isDay(text(name)) ? text(name) : null);
  const [score, followUp, todo, sort] = ['min_score', 'follow_up', 'analysis_todo', 'sort'].map(
    text,
  );

  return {
    status: choices('status', list('status')),
    // `contract` : nom de ce filtre dans les adresses d'avant le sprint P9.
    contract_type: choices('contract_type', [...list('contract_type'), ...list('contract')]),
    remote_policy: choices('remote_policy', list('remote_policy')),
    source: choices('source', list('source')),
    skill: [...new Set(list('skill'))].sort(),
    min_score: /^\d{1,2}$|^100$/.test(score ?? '') ? Number(score) : null,
    applied_from: day('applied_from'),
    applied_to: day('applied_to'),
    follow_up: isOneOf(FOLLOW_UP_FILTERS, followUp) ? followUp : null,
    analysis_todo: todo === 'true' ? true : todo === 'false' ? false : null,
    q: text('q').replace(/\s+/g, ' ').slice(0, SEARCH_MAX).trim(),
    sort: isOneOf(APPLICATION_SORTS, sort) ? sort : DEFAULT_SORT,
  };
}

/** Écrit les filtres avec les noms de l'API, sans ceux qui ne filtrent rien. */
export function filterQuery(filter: ApplicationFilter): string {
  const params = new URLSearchParams();
  for (const name of Object.keys(NO_FILTER) as (keyof ApplicationFilter)[]) {
    const value = filter[name];
    const written = Array.isArray(value) ? value.join(',') : String(value ?? '');
    if (written && written !== String(NO_FILTER[name] ?? '')) params.set(name, written);
  }
  return readableQuery(params);
}

/** Un filtre enregistré, réécrit comme l'adresse pour pouvoir les comparer. */
export function canonicalQuery(query: string): string {
  return filterQuery(readFilter(new URLSearchParams(query)));
}

/** Filtres envoyés aux facettes : le tri n'y change rien. */
export function facetQuery(filter: ApplicationFilter): string {
  return filterQuery({ ...filter, sort: DEFAULT_SORT });
}

/** Une virgule est permise dans une adresse : la garder la laisse lisible. */
export function readableQuery(params: URLSearchParams): string {
  return params.toString().replaceAll('%2C', ',');
}

/** Un filtre actif, et ce qu'il reste une fois son étiquette retirée. */
export interface ActiveFilter {
  id: string;
  label: string;
  without: ApplicationFilter;
}

/**
 * Étiquettes des filtres actifs. La recherche et le tri n'en ont pas : ils se
 * lisent déjà dans la barre d'outils.
 */
export function activeFilters(
  filter: ApplicationFilter,
  skillName: (key: string) => string = (key) => key,
): ActiveFilter[] {
  const tags: ActiveFilter[] = [];
  const add = (id: string, label: string, change: Partial<ApplicationFilter>) =>
    tags.push({ id, label, without: { ...filter, ...change } });

  for (const name of CHOICE_NAMES)
    for (const value of filter[name])
      add(`${name}-${value}`, choiceTag(name, value), {
        [name]: filter[name].filter((other) => other !== value),
      });
  for (const key of filter.skill)
    add(`skill-${key}`, skillName(key), { skill: filter.skill.filter((other) => other !== key) });
  if (filter.min_score !== null)
    add('min_score', `Compatibilité : ${filter.min_score} et plus`, { min_score: null });
  if (filter.follow_up) add('follow_up', FOLLOW_UP_TAGS[filter.follow_up], { follow_up: null });
  if (filter.applied_from)
    add('applied_from', `Envoi depuis le ${formatDate(filter.applied_from)}`, {
      applied_from: null,
    });
  if (filter.applied_to)
    add('applied_to', `Envoi jusqu'au ${formatDate(filter.applied_to)}`, { applied_to: null });
  if (filter.analysis_todo !== null)
    add('analysis_todo', filter.analysis_todo ? 'Analyse à faire' : 'Analyse à jour', {
      analysis_todo: null,
    });
  return tags;
}

const FOLLOW_UP_TAGS: Record<FollowUpFilter, string> = {
  due: 'Relance à faire',
  planned: 'Relance prévue',
  none: 'Sans relance',
};

/** Libellé d'un choix, à sa place dans le panneau. */
export function choiceLabel(name: ChoiceName, value: string): string {
  return CHOICE_LABELS[name][value] ?? value;
}

const CHOICE_LABELS: Record<ChoiceName, Record<string, string>> = {
  status: applicationStatusLabels,
  contract_type: { ...contractTypeLabels, none: 'Non renseigné' },
  remote_policy: { ...remotePolicyLabels, none: 'Non renseigné' },
  source: { ...applicationSourceLabels, none: 'Non renseignée' },
};

/** Sorti de sa ligne, « Autre » ne dit plus de quoi il s'agit : on le précise. */
function choiceTag(name: ChoiceName, value: string): string {
  return PRECISE_TAGS[`${name}-${value}`] ?? choiceLabel(name, value);
}

const PRECISE_TAGS: Record<string, string> = {
  'contract_type-other': 'Autre contrat',
  'contract_type-none': 'Contrat non renseigné',
  'remote_policy-none': 'Télétravail non renseigné',
  'source-other': 'Autre source',
  'source-none': 'Source non renseignée',
};

/** « 1 candidature », « 2 000 candidatures ». */
export function countLabel(total: number): string {
  return `${total.toLocaleString('fr-FR')} candidature${total > 1 ? 's' : ''}`;
}
