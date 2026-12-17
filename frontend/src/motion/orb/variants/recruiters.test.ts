import { describe, expect, it } from 'vitest';
import { ORB_STATES } from '../types';
import { getOrbVariant } from './index';
import { orbitVariant } from './orbit';
import { RECRUITER_VARIANTS, noonVariant, withTempo } from './recruiters';
import { waveVariant } from './wave';

describe('recruiter orbs', () => {
  it('are registered, one per hour of the day, and play every state', () => {
    expect(RECRUITER_VARIANTS.map((variant) => variant.id)).toEqual([
      'morning',
      'noon',
      'afternoon',
      'evening',
      'dusk',
    ]);
    for (const variant of RECRUITER_VARIANTS) {
      expect(getOrbVariant(variant.id)).toBe(variant);
      for (const state of ORB_STATES) expect(variant.states[state]).toBeDefined();
    }
  });

  it('borrow each state from the variant that plays it, at their own tempo', () => {
    const thinking = noonVariant.states.thinking;
    const orbit = orbitVariant.states.thinking;
    expect(thinking && orbit).toBeTruthy();
    if (!thinking || !orbit) return;
    const context = { t: 2, elapsed: 2, level: 0.4 };
    const scaled = { ...context, t: 2 * 1.12 };
    expect(Array.from(thinking.pose(context).stroke)).toEqual(
      Array.from(orbit.pose(scaled).stroke),
    );
  });

  it('only speeds up the clock, never the timing of an entrance', () => {
    const done = waveVariant.states.done;
    const slow = withTempo(done, 0.5);
    const context = { t: 4, elapsed: 0.3, level: 0 };
    const pose = slow.pose(context);
    const reference = done.pose({ ...context, t: 2 });
    expect(pose.reveal).toEqual(reference.reveal);
    expect(pose.sparks).toBe(reference.sparks);
    expect(withTempo(done, 1)).toBe(done);
  });
});
