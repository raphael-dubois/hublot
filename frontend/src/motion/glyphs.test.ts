import { describe, expect, it } from 'vitest';
import {
  ERROR_GLYPHS,
  QUILL_GLYPH,
  TYPING_GLYPHS,
  getErrorGlyph,
  getTypingGlyph,
  glyphPath,
} from './glyphs';
import { STROKE_POINTS } from './stroke';

const ALL = [...TYPING_GLYPHS, ...ERROR_GLYPHS, QUILL_GLYPH];

describe('glyphs', () => {
  it.each(ALL.map((glyph) => [glyph.id, glyph] as const))(
    '%s is a well-formed stroke at any time',
    (_id, glyph) => {
      for (const t of [0, 0.2, 0.7, 1.4, 3.1]) {
        const pose = glyph.pose(t);
        expect(pose.stroke).toHaveLength(STROKE_POINTS * 3);
        expect(pose.stroke.every(Number.isFinite)).toBe(true);
        expect(pose.reveal[0]).toBeGreaterThanOrEqual(0);
        expect(pose.reveal[1]).toBeLessThanOrEqual(1);
        expect(glyphPath(glyph, t)).not.toMatch(/NaN|Infinity/);
      }
      expect(glyphPath(glyph, glyph.still)).toMatch(/^M/);
    },
  );

  it('writes, then erases from the start, and starts again', () => {
    const writing = getTypingGlyph('writing');
    expect(writing.pose(0).reveal).toEqual([0, 0]);
    expect(writing.pose(1.6).reveal[1]).toBe(1);
    expect(writing.pose(2.5).reveal[0]).toBeGreaterThan(0.5);
    expect(Array.from(writing.pose(0.4).stroke)).toEqual(Array.from(writing.pose(3).stroke));
  });

  it('ends every error on the same gentle droop, without shaking', () => {
    const ends = ERROR_GLYPHS.map((glyph) => glyph.pose(glyph.duration ?? 0));
    for (const end of ends) {
      expect(end.reveal).toEqual([0, 1]);
      // Les bouts sont plus bas que le milieu (y vers le bas).
      const first = end.stroke[1] ?? 0;
      const middle = end.stroke[Math.floor(STROKE_POINTS / 2) * 3 + 1] ?? 0;
      expect(first).toBeGreaterThan(middle);
      expect(Array.from(end.stroke)).toEqual(Array.from(ends[0]?.stroke ?? []));
    }
  });

  it('falls back on the default glyphs', () => {
    expect(getTypingGlyph('nope').id).toBe('writing');
    expect(getErrorGlyph('nope').id).toBe('hesitate');
  });
});
