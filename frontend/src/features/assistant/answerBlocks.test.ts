import { describe, expect, it } from 'vitest';
import { splitBlocks } from './answerBlocks';

describe('splitBlocks', () => {
  it('reads paragraphs and short dash lists', () => {
    expect(
      splitBlocks(
        "Bonjour.\nVoici le plan.\n\n- Relancer Nordlys\n- Préparer l'entretien\nEnsuite, souffler.",
      ),
    ).toEqual([
      { kind: 'paragraph', lines: ['Bonjour.', 'Voici le plan.'] },
      { kind: 'list', items: ['Relancer Nordlys', "Préparer l'entretien"] },
      { kind: 'paragraph', lines: ['Ensuite, souffler.'] },
    ]);
  });

  it('gives nothing for an empty answer', () => {
    expect(splitBlocks('  \n\n ')).toEqual([]);
  });
});
