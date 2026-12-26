/**
 * Les couleurs se lisent dans les deux thèmes : chaque texte sur chaque fond où
 * il est posé, au seuil AA (4,5:1), et chaque bord de champ (3:1). Les fonds
 * restent aussi assez éloignés les uns des autres pour qu'on voie une surface.
 */
import { describe, expect, it } from 'vitest';
import splash from '../../index.html?raw';
import css from './tokens.css?raw';

type Palette = Record<string, string>;

/** Les couleurs pleines d'un bloc de `tokens.css`. */
function palette(selector: string): Palette {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  const colors: Palette = {};
  for (const [, name = '', value = ''] of block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)) {
    colors[name] = value;
  }
  return colors;
}

const light = palette(':root');
const dark = { ...light, ...palette(":root[data-theme='dark']") };
const THEMES = [
  ['clair', light],
  ['sombre', dark],
] as const;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(colors: Palette, a: string, b: string): number {
  const [x, y] = [luminance(colors[a]!), luminance(colors[b]!)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TEXT: readonly (readonly [string, string])[] = [
  ...['paper', 'foam', 'sky', 'sky-deep'].map((on) => ['ink', on] as const),
  ...['paper', 'foam', 'sky'].map((on) => ['ink-muted', on] as const),
  ...['paper', 'foam', 'sky'].map((on) => ['sea', on] as const),
  ['on-sea', 'sea'],
  ['on-solid', 'solid'],
  ['on-cire', 'cire'],
  ['ink', 'cire-soft'],
  ['cire-ink', 'cire-soft'],
  ['port', 'paper'],
  ['port', 'port-soft'],
  ['ink', 'port-soft'],
  ['on-port', 'port'],
  ['starboard', 'paper'],
  ['ink', 'starboard-soft'],
];

describe.each(THEMES)('thème %s', (_name, colors) => {
  it.each(TEXT)('--%s se lit sur --%s', (text, surface) => {
    expect(contrast(colors, text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['paper', 'sky', 'foam'])('le bord des champs se voit sur --%s', (surface) => {
    expect(contrast(colors, 'control', surface)).toBeGreaterThanOrEqual(3);
  });
});

describe('le thème sombre « Pleine mer »', () => {
  it("n'est pas presque noir", () => {
    expect(luminance(dark.foam!)).toBeGreaterThan(0.02);
  });

  it('sépare ses surfaces : Écume, Ciel, Papier', () => {
    expect(contrast(dark, 'paper', 'foam')).toBeGreaterThan(1.15);
    expect(contrast(dark, 'sky', 'foam')).toBeGreaterThan(1.08);
    expect(contrast(dark, 'paper', 'sky')).toBeGreaterThan(1.08);
  });

  it("est déjà là sur l'écran de démarrage", () => {
    expect(splash).toContain(`background: ${dark.foam};`);
    expect(splash).toContain(`fill: ${dark.ink};`);
  });
});
