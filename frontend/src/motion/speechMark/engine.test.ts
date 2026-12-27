import { describe, expect, it } from 'vitest';
import { FRAME_RADIUS, orbDetail } from '../orb/geometry';
import { ORB_MOODS, ORB_STATES, type OrbPhase } from '../orb/types';
import { SpeechMarkEngine, blendSpeechMark, stillSpeechMark } from './engine';
import { bubbleAt, drawSpeechMark } from './shape';

const PHASES = [...ORB_STATES, ...ORB_MOODS];
const { hair } = orbDetail(72, 'tight');

/** Fait tourner le moteur à 60 images par seconde, avec un niveau constant. */
function play(engine: SpeechMarkEngine, seconds: number, level = 0, each?: () => void) {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    engine.advance(1 / 60, level);
    each?.();
  }
}

describe('the outline of the bubble', () => {
  it('is a closed line, without a jump', () => {
    const steps = 400;
    for (let i = 0; i < steps; i += 1) {
      const [x, y] = bubbleAt(i / steps);
      const [nextX, nextY] = bubbleAt((i + 1) / steps);
      expect(Math.hypot(nextX - x, nextY - y)).toBeLessThan(2);
    }
  });

  it('is round, with its tip at the bottom left', () => {
    const points = Array.from({ length: 400 }, (_, i) => bubbleAt(i / 400));
    const far = points.filter(([x, y]) => Math.hypot(x, y) > FRAME_RADIUS + 1);
    expect(far.length).toBeGreaterThan(0);
    expect(far.every(([x, y]) => x < 0 && y > 0)).toBe(true);
  });
});

describe('SpeechMarkEngine', () => {
  it('draws clean paths through every state', () => {
    const engine = new SpeechMarkEngine('idle', true);
    for (const phase of PHASES) {
      engine.setPhase(phase);
      play(engine, 0.6, 0.7, () => {
        expect(JSON.stringify(drawSpeechMark(engine.sample(), hair))).not.toMatch(/NaN|null/);
      });
    }
  });

  it('gathers its three lines into three dots to think, then writes again', () => {
    const engine = new SpeechMarkEngine('idle');
    engine.setPhase('thinking');
    play(engine, 2);
    const dots = engine.sample().rows;
    expect(dots.every(({ half, radius }) => half === radius)).toBe(true);
    expect(new Set(dots.map(({ x }) => x)).size).toBe(3);

    engine.setPhase('speaking');
    play(engine, 2, 1);
    expect(engine.sample().rows.every(({ half, radius }) => half > 3 * radius)).toBe(true);
  });

  it('writes on the other side when the person speaks', () => {
    const { rows } = stillSpeechMark('listening');
    const written = stillSpeechMark('speaking').rows;
    rows.forEach((row, i) => expect(row.x).toBeGreaterThan(written[i]!.x));
  });

  it('draws the bubble first when it introduces itself, then rests', () => {
    const engine = new SpeechMarkEngine('idle', true);
    expect(engine.phase).toBe('idle');
    expect(engine.sample().traced).toBe(0);
    play(engine, 1);
    expect(engine.sample().rows[0].half).toBeCloseTo(0);
    play(engine, 2);
    expect(engine.sample().traced).toBe(1);
    expect(engine.sample().rows[0].half).toBeGreaterThan(20);
  });

  it('stays bounded when states change faster than they can play', () => {
    const engine = new SpeechMarkEngine('idle');
    for (let i = 0; i < 200; i += 1) {
      engine.setPhase(PHASES[i % PHASES.length] as OrbPhase);
      engine.advance(1 / 60, 0.5);
    }
    expect(engine.phase).toBe(PHASES[199 % PHASES.length]);
    expect(JSON.stringify(engine.sample())).not.toMatch(/NaN|null/);
  });
});

describe('the settled poses', () => {
  it('give every state its own picture', () => {
    const pictures = PHASES.map((phase) =>
      JSON.stringify(drawSpeechMark(stillSpeechMark(phase), hair)),
    );
    expect(new Set(pictures).size).toBe(PHASES.length);
  });

  it('bring the light back by the shortest way', () => {
    const rest = stillSpeechMark('idle');
    const half = blendSpeechMark({ ...rest, light: 9.9 }, { ...rest, light: 0.1 }, 0.5);
    expect(half.light).toBeCloseTo(10);
  });
});
