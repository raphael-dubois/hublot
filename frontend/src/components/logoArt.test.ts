/**
 * Le logo inline (`LogoMark`) et les fichiers `assets/logo*.svg` sont le même
 * dessin, et ce dessin respecte les règles de DESIGN.md : couleurs de la
 * palette seulement, ni `id`, ni masque, ni filtre, ni dégradé, ni texte, et
 * le cadre en dernier.
 */
import { describe, expect, it } from 'vitest';
import logoSvg from '../../../assets/logo.svg?raw';
import logoMonoSvg from '../../../assets/logo-mono.svg?raw';
import logoOnDarkSvg from '../../../assets/logo-on-dark.svg?raw';
import {
  LOGO_COLORS,
  LOGO_GLINT,
  LOGO_MONO_GLINT,
  LOGO_MONO_HORIZON,
  LOGO_PATHS,
  LOGO_SUN,
  sunOffset,
} from './logoArt';

const PALETTE = new Set([
  '#10293A',
  '#1B5E7B',
  '#134A62',
  '#E4EEF1',
  '#FFFFFF',
  '#FFC933',
  '#E8F0F2',
]);

function parse(svg: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  return doc.documentElement as unknown as SVGSVGElement;
}

/** Formes dessinées, dans l'ordre du document (groupes et titre exclus). */
function shapes(root: Element): Element[] {
  return Array.from(root.querySelectorAll('path, rect, circle, ellipse, polygon'));
}

function rectAttributes(el: Element) {
  return Object.fromEntries(
    ['x', 'y', 'width', 'height', 'rx']
      .filter((name) => el.hasAttribute(name))
      .map((name) => [name, Number(el.getAttribute(name))]),
  );
}

describe.each([
  ['logo.svg', logoSvg],
  ['logo-on-dark.svg', logoOnDarkSvg],
  ['logo-mono.svg', logoMonoSvg],
])('assets/%s', (_name, source) => {
  const root = parse(source);

  it('is a 512 square image named Hublot', () => {
    expect(root.getAttribute('viewBox')).toBe('0 0 512 512');
    expect(root.getAttribute('width')).toBe('512');
    expect(root.getAttribute('role')).toBe('img');
    expect(root.querySelector('title')?.textContent).toBe('Hublot');
  });

  it('has no id, mask, clip path, filter, gradient nor text', () => {
    expect(source).not.toMatch(/\sid=|<mask|clip-?path|<filter|filter=|Gradient|<text/i);
    expect(shapes(root).length).toBeLessThanOrEqual(12);
  });

  it('only uses half-unit coordinates', () => {
    const numbers = source.match(/-?\d+(\.\d+)?/g) ?? [];
    for (const value of numbers) expect(Number(value) * 2).toBe(Math.round(Number(value) * 2));
  });

  it('draws the bubble last', () => {
    expect(shapes(root).at(-1)?.getAttribute('d')).toBe(LOGO_PATHS.bubble);
  });
});

describe('assets/logo.svg', () => {
  const root = parse(logoSvg);

  it('matches the inline LogoMark geometry, piece by piece', () => {
    const [sky, sun, seaDeep, sea, glint, bubble] = shapes(root);
    expect(sky?.getAttribute('d')).toBe(LOGO_PATHS.sky);
    expect(sun?.getAttribute('d')).toBe(LOGO_PATHS.sun);
    expect(seaDeep?.getAttribute('d')).toBe(LOGO_PATHS.seaDeep);
    expect(sea?.getAttribute('d')).toBe(LOGO_PATHS.sea);
    expect(glint && rectAttributes(glint)).toEqual(LOGO_GLINT);
    expect(bubble?.getAttribute('d')).toBe(LOGO_PATHS.bubble);
  });

  it('only uses palette colours, with the exact role of each piece', () => {
    const fills = shapes(root).map((el) => el.getAttribute('fill')?.toUpperCase());
    for (const fill of fills) expect(PALETTE.has(fill ?? '')).toBe(true);
    expect(fills).toEqual([
      LOGO_COLORS.sky,
      LOGO_COLORS.sun,
      LOGO_COLORS.seaDeep,
      LOGO_COLORS.sea,
      LOGO_COLORS.glint,
      LOGO_COLORS.bubble,
    ]);
  });
});

describe('assets/logo-on-dark.svg', () => {
  it('only changes the bubble colour', () => {
    const light = shapes(parse(logoSvg));
    const dark = shapes(parse(logoOnDarkSvg));
    expect(dark.map((el) => el.getAttribute('d'))).toEqual(light.map((el) => el.getAttribute('d')));
    expect(dark.at(-1)?.getAttribute('fill')?.toUpperCase()).toBe(LOGO_COLORS.bubbleOnDark);
    expect(dark.slice(0, -1).map((el) => el.getAttribute('fill'))).toEqual(
      light.slice(0, -1).map((el) => el.getAttribute('fill')),
    );
  });
});

describe('assets/logo-mono.svg', () => {
  const root = parse(logoMonoSvg);

  it('uses a single colour, currentColor', () => {
    const fills = source(root);
    expect(fills).toEqual(['currentColor']);
  });

  it('matches the inline mono geometry', () => {
    const [sun, horizon, glint, bubble] = shapes(root);
    expect(sun?.getAttribute('d')).toBe(LOGO_PATHS.sun);
    expect(horizon && rectAttributes(horizon)).toEqual(LOGO_MONO_HORIZON);
    expect(glint && rectAttributes(glint)).toEqual(LOGO_MONO_GLINT);
    expect(bubble?.getAttribute('d')).toBe(LOGO_PATHS.bubble);
  });
});

/** Toutes les valeurs de `fill` déclarées dans le fichier, sans doublon. */
function source(root: Element): string[] {
  return [
    ...new Set(Array.from(root.querySelectorAll('[fill]')).map((el) => el.getAttribute('fill'))),
  ].filter((fill): fill is string => fill !== null);
}

describe('the rising sun of the logo scene', () => {
  const HORIZON = 250;

  it('is the sun of the logo, whole, at its place', () => {
    // Le soleil du logo est le même disque, coupé à l'horizon.
    const half = Math.sqrt(LOGO_SUN.r ** 2 - (HORIZON - LOGO_SUN.cy) ** 2);
    expect(LOGO_PATHS.sun).toBe(
      `M${Math.round(LOGO_SUN.cx - half)} ${HORIZON}A86 86 0 1 1 ${Math.round(LOGO_SUN.cx + half)} ${HORIZON}Z`,
    );
  });

  it('peeks above the water at 0 and rests on it at 1', () => {
    const top = (height: number) => LOGO_SUN.cy + sunOffset(height) - LOGO_SUN.r;
    const bottom = (height: number) => LOGO_SUN.cy + sunOffset(height) + LOGO_SUN.r;
    expect(top(0)).toBeLessThan(HORIZON);
    expect(top(0)).toBeGreaterThan(HORIZON - 60);
    expect(bottom(1)).toBeCloseTo(HORIZON, 0);
  });

  it('never leaves the frame, whatever the height asked for', () => {
    expect(sunOffset(-3)).toBe(sunOffset(0));
    expect(sunOffset(7)).toBe(sunOffset(1));
    expect(sunOffset(0.5)).toBeLessThan(sunOffset(0.2));
  });
});
