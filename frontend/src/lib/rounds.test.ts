import { describe, expect, it } from 'vitest';
import { roundToPrepare } from './rounds';

const TODAY = '2026-12-25';
const met = (
  round_number: number,
  date: string,
  outcome: 'pending' | 'next_round' = 'pending',
) => ({
  round_number,
  date,
  outcome,
});

describe('roundToPrepare', () => {
  it('starts at the first round', () => {
    expect(roundToPrepare([], TODAY)).toBe(1);
  });

  it('follows the last round when nothing is planned', () => {
    expect(roundToPrepare([met(1, '2026-12-01'), met(2, '2026-12-20')], TODAY)).toBe(3);
  });

  it('is the closest interview planned, today included', () => {
    const planned = [met(1, '2026-12-01', 'next_round'), met(3, '2027-01-08'), met(2, TODAY)];
    expect(roundToPrepare(planned, TODAY)).toBe(2);
  });

  it('moves on once the answer is known', () => {
    expect(roundToPrepare([met(2, TODAY, 'next_round')], TODAY)).toBe(3);
  });
});
