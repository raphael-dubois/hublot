import { describe, expect, it } from 'vitest';
import { STROKE_POINTS } from '../stroke';
import {
  DEFAULT_ENTER,
  OrbEngine,
  blendPose,
  resolveOrbState,
  stillContext,
  stillPose,
} from './engine';
import { drawPose } from './render';
import { ORB_STATES, type OrbPose, type OrbVariant } from './types';
import { ORB_VARIANTS, baseOrbVariant, getOrbVariant } from './variants';

/** Plus grand écart vertical du trait par rapport à sa moyenne. */
function amplitude(pose: OrbPose): number {
  const ys: number[] = [];
  for (let i = 1; i < pose.stroke.length; i += 3) ys.push(pose.stroke[i] ?? 0);
  const mean = ys.reduce((sum, y) => sum + y, 0) / ys.length;
  return Math.max(...ys.map((y) => Math.abs(y - mean)));
}

function expectSamePose(a: OrbPose, b: OrbPose) {
  expect(Array.from(a.stroke)).toEqual(Array.from(b.stroke));
  expect(a.reveal).toEqual(b.reveal);
  expect(a.blob).toEqual(b.blob);
  expect(a.sparks).toBe(b.sparks);
}

/** Même pose, aux erreurs d'arrondi près. */
function expectClosePose(a: OrbPose, b: OrbPose) {
  const close = (x: number, y: number) => Math.abs(x - y) < 1e-4;
  expect(Array.from(a.stroke).every((value, i) => close(value, b.stroke[i] ?? Number.NaN))).toBe(
    true,
  );
  expect(close(a.reveal[0], b.reveal[0]) && close(a.reveal[1], b.reveal[1])).toBe(true);
  expect(close(a.blob.r1, b.blob.r1) && close(a.blob.x2, b.blob.x2)).toBe(true);
}

describe('variants', () => {
  it('have unique ids and fall back on the base variant', () => {
    const ids = ORB_VARIANTS.map((variant) => variant.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getOrbVariant('unknown')).toBe(baseOrbVariant);
    const partial: OrbVariant = { id: 'partial', label: 'Partielle', description: '', states: {} };
    expect(resolveOrbState(partial, 'speaking')).toBe(baseOrbVariant.states.speaking);
  });

  it.each(ORB_VARIANTS.map((variant) => [variant.id, variant] as const))(
    '%s gives a well-formed pose in every state, at every level',
    (_id, variant) => {
      for (const state of ORB_STATES) {
        const definition = resolveOrbState(variant, state);
        for (const level of [0, 0.5, 1]) {
          for (const t of [0, 0.7, 3.3]) {
            const pose = definition.pose({ t, elapsed: t, level });
            expect(pose.stroke).toHaveLength(STROKE_POINTS * 3);
            expect(pose.stroke.every(Number.isFinite)).toBe(true);
            expect(pose.reveal[0]).toBeGreaterThanOrEqual(0);
            expect(pose.reveal[1]).toBeLessThanOrEqual(1);
            expect(pose.blob.r1).toBeGreaterThan(0);
            const drawing = drawPose(pose, t);
            expect(drawing.blobA).toMatch(/Z$/);
            expect(`${drawing.strokeFront}${drawing.strokeBack}`).not.toMatch(/NaN|Infinity/);
          }
        }
      }
    },
  );

  it('speaks louder with a louder voice', () => {
    const speaking = baseOrbVariant.states.speaking;
    const quiet = speaking.pose({ t: 1, elapsed: 1, level: 0 });
    const loud = speaking.pose({ t: 1, elapsed: 1, level: 1 });
    expect(amplitude(loud)).toBeGreaterThan(amplitude(quiet) * 2);
  });

  it('draws the check mark, then lets the sparks go', () => {
    const done = baseOrbVariant.states.done;
    expect(done.pose({ t: 0, elapsed: 0, level: 0 }).reveal[1]).toBe(0);
    const middle = done.pose({ t: 0.7, elapsed: 0.7, level: 0 });
    expect(middle.reveal[1]).toBe(1);
    expect(middle.sparks).toBeGreaterThan(0);
    expect(drawPose(middle, 0.7).sparks).not.toBe('');
    // Une gerbe finie vaut 0 : une transition ne la rejoue pas.
    expect(done.pose({ t: 3, elapsed: 3, level: 0 }).sparks).toBe(0);
  });
});

describe('OrbEngine', () => {
  it('clamps the level it is given', () => {
    const a = new OrbEngine(baseOrbVariant, 'speaking');
    const b = new OrbEngine(baseOrbVariant, 'speaking');
    expectSamePose(a.sample(1, 7), b.sample(1, 1));
    expectSamePose(a.sample(2, -3), b.sample(2, 0));
  });

  it('morphs continuously: no jump when the state changes, the new pose once settled', () => {
    const engine = new OrbEngine(baseOrbVariant, 'idle');
    const before = engine.sample(2, 0.5);
    engine.setState('speaking', 2, 0.5);
    expect(engine.currentState).toBe('speaking');
    expect(engine.isTransitioning(2.1)).toBe(true);
    expectSamePose(engine.sample(2, 0.5), before);

    const settled = 2 + (baseOrbVariant.states.speaking.enter ?? DEFAULT_ENTER) + 0.01;
    const target = baseOrbVariant.states.speaking.pose({
      t: settled,
      elapsed: settled - 2,
      level: 0.5,
    });
    expectSamePose(engine.sample(settled, 0.5), target);
    expect(engine.isTransitioning(settled)).toBe(false);
  });

  it('winds into the passing pose halfway through, then unwinds', () => {
    const loops = getOrbVariant('loops');
    const thinking = resolveOrbState(loops, 'thinking');
    const engine = new OrbEngine(loops, 'idle');
    engine.setState('thinking', 1, 0);
    const half = 1 + (thinking.enter ?? 1) / 2;
    const via = thinking.via?.({ t: half, elapsed: half - 1, level: 0 });
    expect(via).toBeDefined();
    if (via) expectClosePose(engine.sample(half, 0), via);
  });

  it('starts from the current blend when interrupted mid-transition', () => {
    const engine = new OrbEngine(baseOrbVariant, 'idle');
    engine.setState('thinking', 0, 0);
    const midway = engine.sample(0.3, 0);
    engine.setState('done', 0.3, 0);
    expectSamePose(engine.sample(0.3, 0), midway);
  });

  it('ignores a state it is already in', () => {
    const engine = new OrbEngine(baseOrbVariant, 'idle');
    engine.setState('idle', 1);
    expect(engine.isTransitioning(1)).toBe(false);
  });

  it('switches variants with a short morph', () => {
    const engine = new OrbEngine(baseOrbVariant, 'thinking');
    const before = engine.sample(1, 0);
    engine.setVariant(getOrbVariant('orbit'), 1);
    expect(engine.currentVariant.id).toBe('orbit');
    expectSamePose(engine.sample(1, 0), before);
  });
});

describe('blendPose', () => {
  it('returns each end at 0 and 1', () => {
    const a = baseOrbVariant.states.idle.pose({ t: 0, elapsed: 0, level: 0 });
    const b = baseOrbVariant.states.done.pose({ t: 0, elapsed: 2, level: 0 });
    expectSamePose(blendPose(a, b, 0), a);
    expectSamePose(blendPose(a, b, 1), b);
  });
});

describe('stillPose (reduced motion)', () => {
  it('is a fixed, settled pose for every variant and state', () => {
    for (const variant of ORB_VARIANTS) {
      for (const state of ORB_STATES) {
        const pose = stillPose(variant, state);
        expectSamePose(pose, stillPose(variant, state));
        expect(pose.sparks).toBe(0);
      }
    }
  });

  it('shows a fully drawn check mark once done', () => {
    expect(stillPose(baseOrbVariant, 'done').reveal).toEqual([0, 1]);
  });

  it('uses the context chosen by the state, long after it was entered', () => {
    const context = stillContext(baseOrbVariant.states.speaking);
    expect(context).toEqual({ t: 0.3, elapsed: 60, level: 0.45 });
  });
});
