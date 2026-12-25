/** Le backend simulé compare avec les règles de l'API réelle (contrat, section 4.5). */
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { OfferComparison } from '../../api/types';
import { loginAsDemo } from '../../test/utils';
import { db } from '../db';

let first: string;
let second: string;

const compare = (first_id: unknown, second_id: unknown) =>
  api.post<OfferComparison>('/applications/compare', { first_id, second_id });
const saved = async (a: string, b: string) =>
  (
    await api.get<{ comparison: OfferComparison | null }>('/applications/compare', {
      query: { first: a, second: b },
    })
  ).comparison;

beforeEach(async () => {
  await loginAsDemo();
  [first, second] = db().applications.map(({ id }) => id) as [string, string];
});

describe('simulated comparison', () => {
  it('keeps one opinion for the pair, in both directions', async () => {
    expect(await saved(first, second)).toBeNull();
    const comparison = await compare(second, first);
    expect(await saved(first, second)).toEqual(comparison);
    expect(await compare(first, second)).toMatchObject({ first_id: comparison.first_id });
    expect(db().comparisons).toHaveLength(1);
  });

  it('is outdated once an offer changes, and leaves with it', async () => {
    await compare(first, second);
    await api.patch(`/applications/${first}`, { salary: '60 k€' });
    expect((await saved(first, second))?.outdated).toBe(true);
    const archive = await api.get<{ offer_comparisons: OfferComparison[] }>('/account/export');
    expect(archive.offer_comparisons).toMatchObject([{ outdated: true }]);
    await api.delete(`/applications/${second}`);
    expect(db().comparisons).toEqual([]);
  });

  it('refuses the same errors as the real API', async () => {
    await expect(compare(first, first)).rejects.toMatchObject({
      status: 422,
      details: { second_id: 'Choisissez deux candidatures différentes.' },
    });
    await expect(compare(first, 'boreal')).rejects.toMatchObject({ status: 422 });
    await expect(compare(undefined, second)).rejects.toMatchObject({
      details: { first_id: expect.any(String) as string },
    });
    await expect(compare(first, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    db().settings.mockMode = false;
    await expect(compare(first, second)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    expect(await saved(first, second)).toBeNull();
  });
});
