/**
 * La ligne de la page d'accueil : elle ne se coupe jamais, reste dans la page,
 * finit autour du bouton et suit le regard sans le dépasser.
 */
import { describe, expect, it } from 'vitest';
import { DETOURS, DRAWINGS, type Drawing } from './drawings';
import { type Curve, pointAt, reversed } from './pen';
import { advance, buildRoute, reachedAt, type Stops } from './route';

const drawings: [string, Drawing][] = [['detours', DETOURS], ...Object.entries(DRAWINGS)];

/** Une page fictive, avec les sept étapes à droite puis à gauche. */
function page(width: number, count = 7): Stops {
  const phone = width < 760;
  const size = phone ? width * 0.62 : 420;
  const steps = Object.values(DRAWINGS)
    .slice(0, count)
    .map((drawing, index) => ({
      drawing,
      box: {
        x: index % 2 === 0 ? width - size - 60 : 60,
        y: 700 + index * 420,
        width: size,
        height: size * 0.75,
      },
    }));
  return {
    width,
    detours: { x: width * 0.45, y: 100, width: width * 0.45, height: width * 0.36 },
    steps,
    goal: { x: width / 2 - 100, y: 900 + count * 420, width: 200, height: 56 },
  };
}

/** Les points de passage d'un chemin SVG, dans l'ordre. */
function pointsOf(path: string): [number, number][] {
  const numbers = path.match(/-?[\d.]+/g)!.map(Number);
  const points: [number, number][] = [[numbers[0]!, numbers[1]!]];
  for (let i = 2; i < numbers.length; i += 6) points.push([numbers[i + 4]!, numbers[i + 5]!]);
  return points;
}

const ends = (curves: readonly Curve[]) => [
  pointAt(curves[0]!, 0),
  pointAt(curves[curves.length - 1]!, 1),
];

describe('drawings', () => {
  it.each(drawings)('%s is one line, from the left edge to the right edge', (_, drawing) => {
    const [first, last] = ends(drawing.curves);
    expect(first).toEqual([0, drawing.ground]);
    expect(last![0]).toBeCloseTo(drawing.width);
    expect(last![1]).toBeCloseTo(drawing.ground);
    drawing.curves.slice(1).forEach((curve, index) => {
      const [, , , , , , x, y] = drawing.curves[index]!;
      expect([curve[0], curve[1]]).toEqual([x, y]);
    });
  });

  it('can be drawn from right to left', () => {
    const [first, last] = ends(reversed(DRAWINGS.offer.curves));
    expect(first).toEqual([400, 262]);
    expect(last).toEqual([0, 262]);
  });
});

describe('buildRoute', () => {
  it.each([360, 390, 768, 1440, 2560])('stays inside a page of %i px', (width) => {
    const route = buildRoute(page(width));
    expect(route.path).not.toMatch(/NaN|undefined|Infinity/);
    expect(route.length).toBeGreaterThan(width * 7);
    expect(route.suns).toHaveLength(8);
    const [start, ...rest] = pointsOf(route.path);
    expect(start![0]).toBe(-20);
    for (const [x] of rest) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(width);
    }
  });

  it.each([7, 6])('ends by going all the way around the button (%i steps)', (count) => {
    const stops = page(1440, count);
    const { goal } = stops;
    const around = pointsOf(buildRoute(stops).path).slice(-10);
    const [xs, ys] = [around.map(([x]) => x), around.map(([, y]) => y)];
    expect(Math.min(...xs)).toBeLessThan(goal.x);
    expect(Math.max(...xs)).toBeGreaterThan(goal.x + goal.width);
    expect(Math.min(...ys)).toBeLessThan(goal.y);
    expect(Math.max(...ys)).toBeGreaterThan(goal.y + goal.height);
  });

  it('is cut from one drawing to the next, without a gap', () => {
    const { sections, length } = buildRoute(page(1440));
    expect(sections).toHaveLength(9);
    let [from, joint] = [0, pointsOf(sections[0]!.path)[0]!];
    for (const section of sections) {
      const points = pointsOf(section.path);
      expect(section.from).toBeCloseTo(from);
      expect(points[0]).toEqual(joint);
      [from, joint] = [from + section.length, points.at(-1)!];
    }
    expect(from).toBeCloseTo(length);
  });

  it('raises the suns one after the other', () => {
    const from = buildRoute(page(1440)).suns.map((sun) => sun.from);
    expect(from).toEqual([...from].sort((a, b) => a - b));
  });
});

describe('reachedAt', () => {
  const route = buildRoute(page(1440));

  it('draws the detours of the hero at once, however small the screen', () => {
    expect(reachedAt(route, 0)).toBe(route.opening);
    expect(route.opening).toBeGreaterThan(1000);
  });

  it('goes forward with the eye, up to the end', () => {
    let before = 0;
    for (let y = 0; y <= 4200; y += 50) {
      const reached = reachedAt(route, y);
      expect(reached).toBeGreaterThanOrEqual(before);
      before = reached;
    }
    expect(reachedAt(route, 1e6)).toBeCloseTo(route.length);
  });
});

describe('advance', () => {
  it.each([
    [0, 18_000],
    [18_000, 1200],
  ])('goes from %i to %i without overshooting, in a few seconds', (from, to) => {
    let drawn = from;
    let seconds = 0;
    while (drawn !== to && seconds < 10) {
      const next = advance(drawn, to, 1 / 60);
      expect(Math.abs(to - next)).toBeLessThan(Math.abs(to - drawn));
      drawn = next;
      seconds += 1 / 60;
    }
    expect(drawn).toBe(to);
    expect(seconds).toBeLessThan(6);
  });

  it('stays on screen behind a quick reader', () => {
    const route = buildRoute(page(1440));
    let [drawn, y] = [route.opening, 700];
    // 1 100 px par seconde : on parcourt la page sans s'arrêter.
    while (y < 3400) {
      y += 1100 / 60;
      drawn = advance(drawn, reachedAt(route, y), 1 / 60, route.opening);
      expect(drawn).toBeGreaterThan(reachedAt(route, y - 700));
    }
  });

  it('draws the detours of the title without rushing', () => {
    const [slow, fast] = [advance(0, 3000, 0.01, 1600), advance(1600, 4600, 0.01, 1600) - 1600];
    expect(slow).toBeLessThan(fast / 2);
  });
});
