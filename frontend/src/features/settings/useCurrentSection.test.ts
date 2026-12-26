import { describe, expect, it } from 'vitest';
import { currentSection } from './useCurrentSection';

const at = (...tops: number[]) => tops.map((top, i) => ({ id: `s${i}`, top }));

describe('the section being read', () => {
  it('is the first one at the top of the page, even before its title gets there', () => {
    expect(currentSection(at(400, 1200, 2000), 900, false)).toBe('s0');
  });

  it('is the last one whose title went past the upper third', () => {
    expect(currentSection(at(-800, 120, 900), 900, false)).toBe('s1');
    expect(currentSection(at(-800, 320, 900), 900, false)).toBe('s0');
  });

  it('is the last one at the end of the page', () => {
    expect(currentSection(at(-900, -200, 600), 900, true)).toBe('s2');
  });

  it('is nothing without a section', () => {
    expect(currentSection([], 900, false)).toBeNull();
  });
});
