/**
 * Filtres dans l'adresse : lecture tolérante, écriture unique, étiquettes.
 */
import { describe, expect, it } from 'vitest';
import { activeFilters, filterQuery, NO_FILTER, readFilter } from './filters';

const read = (query: string) => readFilter(new URLSearchParams(query));

describe('readFilter and filterQuery', () => {
  it('writes the same filter the same way, whatever the order', () => {
    const query = 'status=applied,interview&contract_type=cdi,none&skill=docker,rust&q=chef+projet';
    expect(filterQuery(read(query))).toBe(query);
    expect(
      filterQuery(
        read(
          'q=+chef++projet&skill=rust,docker,rust&contract_type=none,cdi&status=interview,applied',
        ),
      ),
    ).toBe(query);
  });

  it('keeps every filter of the API', () => {
    const query =
      'status=offer&contract_type=cdd&remote_policy=remote&source=referral&skill=api-rest' +
      '&min_score=70&applied_from=2026-11-01&applied_to=2026-12-31&follow_up=due' +
      '&analysis_todo=false&q=lyon&sort=score_desc';
    expect(filterQuery(read(query))).toBe(query);
  });

  it('still opens the addresses shared before', () => {
    expect(filterQuery(read('contract=cdi&status=applied&view=list&sort=follow_up_asc'))).toBe(
      'status=applied&contract_type=cdi&sort=follow_up_asc',
    );
  });

  it('ignores what it does not know, so that the API never refuses the page', () => {
    expect(
      read(
        'status=ghosted&contract_type=&min_score=101&applied_from=2026-02-31&applied_to=hier' +
          '&follow_up=late&analysis_todo=maybe&sort=random',
      ),
    ).toEqual(NO_FILTER);
    expect(filterQuery(NO_FILTER)).toBe('');
    expect(read(`q=${'a'.repeat(300)}`).q).toHaveLength(200);
  });
});

describe('activeFilters', () => {
  it('names each filter on its own, and removes only that one', () => {
    const filter = read(
      'contract_type=cdi,other,none&source=other&skill=docker&min_score=70&follow_up=due' +
        '&applied_from=2026-12-01&q=lyon&sort=score_desc',
    );
    const tags = activeFilters(filter, (key) => (key === 'docker' ? 'Docker' : key));
    expect(tags.map((tag) => tag.label)).toEqual([
      'CDI',
      'Autre contrat',
      'Contrat non renseigné',
      'Autre source',
      'Docker',
      'Compatibilité : 70 et plus',
      'Relance à faire',
      'Envoi depuis le 1 décembre 2026',
    ]);
    expect(filterQuery(tags[1]!.without)).toBe(
      'contract_type=cdi,none&source=other&skill=docker&min_score=70&applied_from=2026-12-01' +
        '&follow_up=due&q=lyon&sort=score_desc',
    );
  });

  it('leaves the search and the sort to the toolbar', () => {
    expect(activeFilters(read('q=lyon&sort=company_asc'))).toEqual([]);
  });
});
