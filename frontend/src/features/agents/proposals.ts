/** Les recherches proposées par les agents, en mots : ce qui change, et ce qui reste. */
import type { JobCriteria, SearchProposal } from '../../api/types';
import { offerContractLabels } from '../offers/offerText';

export interface CriteriaRow {
  /** Le même libellé que dans le formulaire de la recherche. */
  label: string;
  /** `null` pour une nouvelle recherche. */
  before: string | null;
  after: string;
}

/** Chaque critère du formulaire, comme la personne le lirait. */
function valuesOf(criteria: JobCriteria): [label: string, value: string][] {
  const { query, place, radius_km: radius, contract_type, posted_within_days: days } = criteria;
  const around = radius === null ? '' : radius === 0 ? ', dans la ville' : `, ${radius} km`;
  return [
    ['Poste', query],
    ['Lieu', place ? `${place}${around}` : 'Toute la France'],
    ['Contrat', contract_type ? offerContractLabels[contract_type] : 'Tous'],
    ['Publiée depuis', days === 1 ? '24 heures' : `${days} jours`],
  ];
}

/** Ce qui change ou, pour une nouvelle recherche, tous ses critères. */
export function changesOf({ before, after }: Pick<SearchProposal, 'before' | 'after'>) {
  const old = before && new Map(valuesOf(before));
  return valuesOf(after).flatMap(([label, value]): CriteriaRow[] => {
    const known = old?.get(label) ?? null;
    return known === value ? [] : [{ label, before: known, after: value }];
  });
}

/**
 * « Contrat : Alternance. Publiée depuis : 30 jours. » : ce que l'agent laisse tel quel. Un
 * filtre oublié là peut cacher les offres que la personne attend.
 */
export function unchangedText({ before, after }: Pick<SearchProposal, 'before' | 'after'>) {
  if (!before) return '';
  const old = new Map(valuesOf(before));
  return valuesOf(after)
    .filter(([label, value]) => old.get(label) === value)
    .map(([label, value]) => `${label} : ${value}.`)
    .join(' ');
}
