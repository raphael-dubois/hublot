import { describe, expect, it } from 'vitest';
import { momentText, visitSummary, visitTime } from './visits';

const now = new Date(2026, 11, 30, 15, 0);
const visit = (at: Date, offers = 0, words = 0) => ({
  started_at: at.toISOString(),
  ended_at: at.toISOString(),
  offers,
  words,
});

describe('visits', () => {
  it('says when the agent came, as one would', () => {
    expect(visitTime(visit(new Date(2026, 11, 30, 7, 2)), now)).toBe("Aujourd'hui, 7 h 02");
    expect(visitTime(visit(new Date(2026, 11, 29, 19, 4)), now)).toBe('Hier, 19 h 04');
    expect(visitTime(visit(new Date(2026, 11, 3, 0, 30)), now)).toBe('jeu. 3 déc., 0 h 30');
  });

  it('says it inside a sentence too', () => {
    const at = (day: number, hour: number, minute: number) =>
      momentText(new Date(2026, 11, day, hour, minute).toISOString(), now);
    expect(at(30, 7, 2)).toBe("aujourd'hui à 7 h 02");
    expect(at(29, 19, 4)).toBe('hier à 19 h 04');
    expect(at(3, 8, 12)).toBe('le 3 décembre à 8 h 12');
  });

  it('counts what it read and what it left', () => {
    expect(visitSummary(visit(now, 0))).toBe('Aucune offre ouverte');
    expect(visitSummary(visit(now, 1))).toBe('1 offre lue');
    expect(visitSummary(visit(now, 14))).toBe('14 offres lues');
    expect(visitSummary(visit(now, 1, 1))).toBe('1 offre lue, 1 mot laissé');
    expect(visitSummary(visit(now, 14, 2))).toBe('14 offres lues, 2 mots laissés');
  });
});
