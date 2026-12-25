/**
 * Conclusions du bilan : le groupe mis en avant dans chaque dimension, et les
 * accords.
 */
import { describe, expect, it } from 'vitest';
import type { SearchReview } from '../../../api/types';
import { comparison, conclusion } from './reviewText';

const review: SearchReview = {
  sent: 24,
  waiting: 12,
  interviews: 5,
  offers: 1,
  rejected: 6,
  interview_rate: 21,
  by_source: [
    { key: 'referral', sent: 4, interviews: 3, rate: 75 },
    { key: 'none', sent: 20, interviews: 2, rate: 10 },
  ],
  by_contract_type: [{ key: 'apprenticeship', sent: 6, interviews: 4, rate: 67 }],
  by_score: [{ key: 'high', sent: 8, interviews: 5, rate: 63 }],
  best: null,
};

describe('conclusion', () => {
  it('names the group in a sentence, whatever the dimension', () => {
    const title = (best: SearchReview['best']) => conclusion({ ...review, best }).title;
    expect(title({ dimension: 'source', key: 'referral' })).toBe(
      'Ce qui marche le mieux\u00a0: la recommandation.',
    );
    expect(title({ dimension: 'contract_type', key: 'apprenticeship' })).toMatch(/l'alternance\.$/);
    expect(title({ dimension: 'score', key: 'high' })).toMatch(/les annonces très compatibles\.$/);
  });

  it('agrees with one or several', () => {
    const detail = (change: Partial<SearchReview>) => conclusion({ ...review, ...change }).detail;
    expect(detail({})).toBe('5 entretiens pour 24 candidatures envoyées.');
    expect(detail({ interviews: 1 })).toBe('1 entretien pour 24 candidatures envoyées.');
    expect(detail({ interviews: 0, waiting: 1 })).toBe('1 candidature attend encore une réponse.');
    expect(detail({ interviews: 0, waiting: 0 })).toBe('24 candidatures envoyées.');
  });
});

describe('comparison', () => {
  it('needs two rates, unless the conclusion is about this group', () => {
    expect(comparison(review, 'source')).toBeNull();
    const best = { dimension: 'source', key: 'referral' } as const;
    expect(comparison({ ...review, best }, 'source')).toMatchObject({
      rated: [{ key: 'referral' }],
      few: [],
      missing: 20,
    });
  });
});
