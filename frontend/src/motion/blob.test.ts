import { describe, expect, it } from 'vitest';
import {
  blobOutline,
  lerpBlob,
  metaballBridge,
  organicRadius,
  singleBlob,
  splitBlob,
} from './blob';

describe('blob poses', () => {
  it('starts as one round and ends as two separate ones', () => {
    const joined = splitBlob(34, 0, 0);
    expect(joined.x1).toBeCloseTo(joined.x2);
    expect(joined.r1).toBe(34);

    const apart = splitBlob(34, 1, 0);
    const distance = Math.hypot(apart.x2 - apart.x1, apart.y2 - apart.y1);
    expect(distance).toBeGreaterThan(apart.r1 + apart.r2);
    expect(apart.r1).toBeLessThan(34);
  });

  it('clamps the split amount', () => {
    expect(splitBlob(34, 4, 1)).toEqual(splitBlob(34, 1, 1));
  });

  it('interpolates field by field', () => {
    const mid = lerpBlob(singleBlob(10, 0, 0, 0), singleBlob(20, 10, -10, 0.1), 0.5);
    expect(mid).toMatchObject({ r1: 15, x1: 5, y1: -5, wobble: 0.05, opacity: 1 });
  });
});

describe('blobOutline', () => {
  it('is a closed path that stays within the wobble', () => {
    const path = blobOutline(0, 0, 30, 0.05, 1.2);
    expect(path.startsWith('M')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    for (let angle = 0; angle < Math.PI * 2; angle += 0.1) {
      const r = organicRadius(30, angle, 0.05, 1.2);
      expect(r).toBeGreaterThanOrEqual(30 * 0.95);
      expect(r).toBeLessThanOrEqual(30 * 1.05);
    }
  });

  it('draws nothing for a vanished round', () => {
    expect(blobOutline(0, 0, 0, 0.05, 0)).toBe('');
  });
});

describe('metaballBridge', () => {
  it('links two close rounds', () => {
    expect(metaballBridge(-20, 0, 25, 20, 0, 25)).toMatch(/^M.*C.*L.*C.*Z$/);
  });

  it('vanishes when the rounds drift apart or overlap entirely', () => {
    expect(metaballBridge(-60, 0, 20, 60, 0, 20)).toBe('');
    expect(metaballBridge(0, 0, 30, 1, 0, 10)).toBe('');
  });
});
