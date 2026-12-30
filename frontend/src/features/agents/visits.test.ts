import { describe, expect, it } from 'vitest';
import { visitSummary, visitTime } from './visits';

const now = new Date(2026, 11, 30, 15, 0);
const visit = (at: Date, offers = 0) => ({
  started_at: at.toISOString(),
  ended_at: at.toISOString(),
  offers,
  words: 0,
});

describe('visits', () => {
  it('says when the agent came, as one would', () => {
    expect(visitTime(visit(new Date(2026, 11, 30, 7, 2)), now)).toBe("Aujourd'hui, 7 h 02");
    expect(visitTime(visit(new Date(2026, 11, 29, 19, 4)), now)).toBe('Hier, 19 h 04');
    expect(visitTime(visit(new Date(2026, 11, 3, 0, 30)), now)).toBe('jeu. 3 déc., 0 h 30');
  });

  it('counts the offers it read', () => {
    expect(visitSummary(visit(now, 0))).toBe('Aucune offre ouverte');
    expect(visitSummary(visit(now, 1))).toBe('1 offre lue');
    expect(visitSummary(visit(now, 14))).toBe('14 offres lues');
  });
});
