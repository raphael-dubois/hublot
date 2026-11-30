/**
 * Tests du nom de fichier tiré de `Content-Disposition`.
 */
import { describe, expect, it } from 'vitest';
import { filenameFromDisposition } from './client';

describe('filenameFromDisposition', () => {
  it('reads a quoted filename', () => {
    expect(filenameFromDisposition('attachment; filename="hublot-export.json"', 'x.json')).toBe(
      'hublot-export.json',
    );
  });

  it('falls back when the header is missing', () => {
    expect(filenameFromDisposition(null, 'hublot-export.json')).toBe('hublot-export.json');
  });
});
