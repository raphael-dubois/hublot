import { describe, expect, it } from 'vitest';
import { stillPose } from './engine';
import { FRAME_RADIUS, frameDiameter, orbDetail, orbViewBox } from './geometry';
import { type OrbDrawing, drawPose, sunPath } from './render';
import { ORB_MOODS, ORB_STATES, type OrbPhase } from './types';
import { DEFAULT_ORB_VARIANT } from './variants';

function draw(phase: OrbPhase, size = 160, fit: 'stage' | 'tight' = 'stage'): OrbDrawing {
  const detail = orbDetail(size, fit);
  return drawPose(stillPose(DEFAULT_ORB_VARIANT, phase, detail.lines), detail);
}

/** Les points d'un chemin fait de segments droits. */
function points(path: string): [number, number][] {
  return Array.from(path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g), (m) => [Number(m[1]), Number(m[2])]);
}

describe('drawPose', () => {
  it.each([...ORB_STATES, ...ORB_MOODS])('draws %s without a single invalid number', (phase) => {
    for (const size of [16, 24, 56, 160, 320]) {
      expect(JSON.stringify(draw(phase, size))).not.toMatch(/NaN|Infinity|null/);
    }
  });

  it('rests the frame on the horizon, and closes it on success', () => {
    const lowest = (phase: OrbPhase) => Math.max(...points(draw(phase).frame).map(([, y]) => y));
    expect(lowest('idle')).toBeLessThan(FRAME_RADIUS / 2);
    expect(lowest('done')).toBeCloseTo(FRAME_RADIUS, -1);
  });

  it('puts the check only on success', () => {
    for (const phase of ORB_STATES) expect(draw(phase).check !== '').toBe(phase === 'done');
  });

  it('keeps a line of water whole when it reflects nothing', () => {
    const [line] = draw('error').water;
    const right = Math.max(...points(line?.left ?? '').map(([x]) => x));
    const left = Math.min(...points(line?.right ?? '').map(([x]) => x));
    expect(right).toBeGreaterThan(left);
  });

  it('turns the sun red only on an error, without its reflection', () => {
    for (const phase of ORB_STATES) expect(draw(phase).sun.warn).toBe(phase === 'error' ? 1 : 0);
    expect(draw('error').water.every(({ shine }) => shine === '')).toBe(true);
  });
});

describe('sunPath', () => {
  it('is a full disc above the horizon, a slice on it, and nothing below', () => {
    expect(sunPath(-30, 10, 0).match(/A/g)).toHaveLength(2);
    const slice = sunPath(0, 10, 4);
    expect(slice.match(/A/g)).toHaveLength(1);
    expect(slice).toContain('4Z');
    expect(sunPath(20, 10, 4)).toBe('');
  });
});

describe('the size of the orb', () => {
  it('fills its box with the frame when it is tight', () => {
    expect(orbViewBox('stage')).toBe('-100 -100 200 200');
    expect(frameDiameter(72, 'tight')).toBeGreaterThan(62);
    expect(frameDiameter(72, 'stage')).toBeLessThan(50);
  });

  it('shows fewer lines when small, and never thinner than the screen can draw', () => {
    const counts = [16, 24, 56, 160].map((size) => orbDetail(size, 'tight').lines);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    for (const size of [16, 24, 56, 160, 320]) {
      const pixels = orbDetail(size, 'tight').hair(0.1) * (size / 140);
      expect(pixels).toBeGreaterThan(1.1);
    }
  });
});
