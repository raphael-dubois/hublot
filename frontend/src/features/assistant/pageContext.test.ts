import { describe, expect, it } from 'vitest';
import { pageContextFor } from './pageContext';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('pageContextFor', () => {
  it('names the page that Hublot reads', () => {
    expect(pageContextFor('/app')).toEqual({ ref: { kind: 'dashboard' }, label: "Aujourd'hui" });
    expect(pageContextFor('/app/journal/').ref).toEqual({ kind: 'journal' });
    expect(pageContextFor('/app/settings').label).toBe('Paramètres');
  });

  it('sends the id of an application or of interview results', () => {
    expect(pageContextFor(`/app/applications/${ID}`).ref).toEqual({ kind: 'application', id: ID });
    expect(pageContextFor(`/app/interviews/${ID}/results`).ref).toEqual({
      kind: 'interview_results',
      id: ID,
    });
    expect(pageContextFor('/app/interviews').ref).toEqual({ kind: 'interviews' });
  });

  it('sends both offers of a comparison, or none', () => {
    const other = ID.replace(/^./, '9');
    const compare = (search: string) => pageContextFor('/app/applications/compare', search).ref;
    expect(compare(`?first=${ID}&second=${other}`)).toEqual({
      kind: 'comparison',
      id: ID,
      second_id: other,
    });
    expect(compare(`?first=${ID}`)).toEqual({ kind: 'comparison' });
    expect(compare(`?first=${ID}&second=autre`)).toEqual({ kind: 'comparison' });
  });

  it('drops an id that is not one', () => {
    expect(pageContextFor('/app/applications/nouvelle').ref).toEqual({ kind: 'application' });
    // La comparaison n'est pas une candidature.
    expect(pageContextFor('/app/applications/compare').ref).toEqual({ kind: 'comparison' });
  });

  it('falls back to "other" outside the known pages', () => {
    expect(pageContextFor('/app/ailleurs').ref).toEqual({ kind: 'other' });
    expect(pageContextFor('/studio').ref).toEqual({ kind: 'other' });
  });
});
