import { describe, expect, it } from 'vitest';
import type { JobCriteria } from '../../api/types';
import { changesOf, unchangedText } from './proposals';

const criteria = (fields: Partial<JobCriteria> = {}): JobCriteria => ({
  query: 'n',
  place: null,
  town_code: null,
  radius_km: null,
  contract_type: 'apprenticeship',
  posted_within_days: 30,
  sites: [],
  ...fields,
});

describe('a proposed search', () => {
  it('shows each criterion that changes, and says which filters stay', () => {
    const change = {
      before: criteria(),
      after: criteria({
        query: 'administrateur systèmes réseaux',
        place: 'Grenoble',
        town_code: '38185',
        radius_km: 30,
      }),
    };
    expect(changesOf(change)).toEqual([
      { label: 'Poste', before: 'n', after: 'administrateur systèmes réseaux' },
      { label: 'Lieu', before: 'Toute la France', after: 'Grenoble, 30 km' },
    ]);
    expect(unchangedText(change)).toBe('Contrat : Alternance. Publiée depuis : 30 jours.');
  });

  it('tells a filter that is emptied from one that stays', () => {
    const change = { before: criteria(), after: criteria({ contract_type: null }) };
    expect(changesOf(change)).toEqual([{ label: 'Contrat', before: 'Alternance', after: 'Tous' }]);
  });

  it('shows a radius of zero, and a day', () => {
    const near = criteria({ place: 'Lyon', town_code: '69123', radius_km: 0 });
    expect(
      changesOf({ before: { ...near, radius_km: 10 }, after: { ...near, posted_within_days: 1 } }),
    ).toEqual([
      { label: 'Lieu', before: 'Lyon, 10 km', after: 'Lyon, dans la ville' },
      { label: 'Publiée depuis', before: '30 jours', after: '24 heures' },
    ]);
  });

  it('lists every criterion of a new search', () => {
    const search = { before: null, after: criteria({ contract_type: null }) };
    expect(changesOf(search).map(({ before, after }) => [before, after])).toEqual([
      [null, 'n'],
      [null, 'Toute la France'],
      [null, 'Tous'],
      [null, '30 jours'],
    ]);
    expect(unchangedText(search)).toBe('');
  });
});
