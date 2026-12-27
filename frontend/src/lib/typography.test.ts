/**
 * Tests de la typographie française (espaces insécables).
 */
import { describe, expect, it } from 'vitest';
import { frenchSpacing, quoteFr } from './typography';

describe('frenchSpacing', () => {
  it('binds high punctuation and colons to the previous word', () => {
    expect(frenchSpacing('Prêt ? Oui ! Note : 72')).toBe('Prêt ? Oui ! Note : 72');
  });

  it('keeps a number with its unit', () => {
    expect(frenchSpacing('Comptable chez Acme, à 9 km.')).toBe('Comptable chez Acme, à 9\u00a0km.');
  });

  it('keeps URLs and times untouched', () => {
    expect(frenchSpacing('https://hublot.app à 14:05')).toBe('https://hublot.app à 14:05');
  });
});

describe('quoteFr', () => {
  it('wraps text in French quotes with non-breaking spaces', () => {
    expect(quoteFr('Pourquoi nous ?')).toBe('« Pourquoi nous ? »');
  });
});
