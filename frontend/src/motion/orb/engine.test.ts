import { describe, expect, it } from 'vitest';
import { OrbEngine, blendSky, stillPose } from './engine';
import { MAX_WATER_LINES } from './geometry';
import { ORB_MOODS, ORB_STATES, type OrbPhase } from './types';
import { DEFAULT_ORB_VARIANT, ORB_VARIANTS, getOrbVariant } from './variants';

const LINES = MAX_WATER_LINES;
const PHASES = [...ORB_STATES, ...ORB_MOODS];

/** Fait tourner le moteur à 60 images par seconde, avec un niveau constant. */
function play(engine: OrbEngine, seconds: number, level = 0, each?: () => void) {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    engine.advance(1 / 60, level);
    each?.();
  }
}

function numbers(engine: OrbEngine): number[] {
  const { sky, water } = engine.sample(LINES);
  return [sky, ...water].flatMap((pose) => Object.values<number>({ ...pose }));
}

describe('OrbEngine', () => {
  it.each(ORB_VARIANTS.map((variant) => [variant.id, variant] as const))(
    'draws finite poses for %s, through every state',
    (_id, variant) => {
      const engine = new OrbEngine(variant, 'idle');
      for (const phase of PHASES) {
        engine.setPhase(phase);
        play(engine, 0.5, 0.7, () => expect(numbers(engine).every(Number.isFinite)).toBe(true));
      }
    },
  );

  it('never jumps from one state to the next', () => {
    const engine = new OrbEngine(DEFAULT_ORB_VARIANT, 'idle');
    play(engine, 2);
    for (const phase of ['speaking', 'thinking', 'done', 'idle', 'listening', 'error'] as const) {
      const before = engine.sample(LINES).sky;
      engine.setPhase(phase);
      engine.advance(1 / 60, 0);
      const after = engine.sample(LINES).sky;
      expect(Math.abs(after.horizon - before.horizon)).toBeLessThan(1);
      expect(Math.abs(after.sunY - before.sunY)).toBeLessThan(1);
      play(engine, 0.8);
    }
  });

  it('settles into the pose of its state', () => {
    const engine = new OrbEngine(DEFAULT_ORB_VARIANT, 'idle');
    engine.setPhase('done');
    play(engine, 3);
    const { sky, water } = engine.sample(LINES);
    expect(sky.closed).toBe(1);
    expect(sky.check).toBe(1);
    expect(water.every(({ half }) => half === 0)).toBe(true);
  });

  it('lifts the sun with the voice, and the horizon with the microphone', () => {
    const quiet = new OrbEngine(DEFAULT_ORB_VARIANT, 'speaking');
    const loud = new OrbEngine(DEFAULT_ORB_VARIANT, 'speaking');
    play(quiet, 1, 0);
    play(loud, 1, 1);
    // y vers le bas : plus haut, c'est plus petit.
    expect(loud.sample(LINES).sky.sunY).toBeLessThan(quiet.sample(LINES).sky.sunY);

    quiet.setPhase('listening');
    loud.setPhase('listening');
    play(quiet, 2, 0);
    play(loud, 2, 1);
    expect(loud.sample(LINES).sky.horizon).toBeLessThan(quiet.sample(LINES).sky.horizon - 20);
  });

  it('lets the voice travel down the water, line after line', () => {
    const engine = new OrbEngine(DEFAULT_ORB_VARIANT, 'listening');
    play(engine, 1, 0);
    play(engine, 0.12, 1);
    const { water } = engine.sample(LINES);
    const first = water[0]?.shine ?? 0;
    const last = water[LINES - 1]?.shine ?? 0;
    expect(first).toBeGreaterThan(last + 0.3);
  });

  it('brings the light back by the shortest way after a long thought', () => {
    const engine = new OrbEngine(DEFAULT_ORB_VARIANT, 'idle');
    engine.setPhase('thinking');
    play(engine, 30);
    engine.setPhase('idle');
    let previous = engine.sample(LINES).sky.light;
    let travelled = 0;
    play(engine, 1.2, 0, () => {
      const { light } = engine.sample(LINES).sky;
      const step = Math.abs(Math.atan2(Math.sin(light - previous), Math.cos(light - previous)));
      travelled += step;
      previous = light;
    });
    expect(travelled).toBeLessThan(2 * Math.PI);
  });

  it('draws the frame first when it says hello, then rests like Hublot', () => {
    const engine = new OrbEngine(getOrbVariant('hello'), 'idle');
    expect(engine.phase).toBe('idle');
    expect(engine.sample(LINES).sky.traced).toBe(0);
    play(engine, 1.5);
    expect(engine.sample(LINES).sky.traced).toBe(1);
    play(engine, 4);
    const rested = new OrbEngine(DEFAULT_ORB_VARIANT, 'idle');
    play(rested, 5.5);
    expect(engine.sample(LINES).sky.horizon).toBeCloseTo(rested.sample(LINES).sky.horizon);
    expect(engine.sample(LINES).sky.sunY).toBeCloseTo(rested.sample(LINES).sky.sunY);
  });

  it('stays bounded when states change faster than they can play', () => {
    const engine = new OrbEngine(DEFAULT_ORB_VARIANT, 'idle');
    for (let i = 0; i < 200; i += 1) {
      engine.setPhase(PHASES[i % PHASES.length] as OrbPhase);
      engine.advance(1 / 60, 0.5);
    }
    expect(numbers(engine).every(Number.isFinite)).toBe(true);
    expect(engine.phase).toBe(PHASES[199 % PHASES.length]);
  });
});

describe('stillPose', () => {
  it('gives every state its own picture', () => {
    const pictures = PHASES.map((phase) =>
      JSON.stringify(stillPose(DEFAULT_ORB_VARIANT, phase, LINES)),
    );
    expect(new Set(pictures).size).toBe(PHASES.length);
  });
});

describe('blendSky', () => {
  it('takes the shortest way around the frame', () => {
    const { sky } = stillPose(DEFAULT_ORB_VARIANT, 'idle', LINES);
    const half = blendSky({ ...sky, light: -3 }, { ...sky, light: 3 }, 0.5);
    expect(Math.abs(Math.cos(half.light) + 1)).toBeLessThan(0.01);
  });
});

describe('the temperaments', () => {
  it('have unique ids, and fall back on Hublot', () => {
    const ids = ORB_VARIANTS.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getOrbVariant('nope')).toBe(DEFAULT_ORB_VARIANT);
  });

  it('give every hour its own height of sun and place of light', () => {
    const hours = ['morning', 'noon', 'afternoon', 'evening', 'dusk'].map(getOrbVariant);
    expect(hours.map(({ id }) => id)).toEqual(['morning', 'noon', 'afternoon', 'evening', 'dusk']);
    expect(new Set(hours.map(({ sun }) => sun)).size).toBe(5);
    expect(new Set(hours.map(({ light }) => light)).size).toBe(5);
  });
});
