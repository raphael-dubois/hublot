/**
 * Exporte le logo de façon reproductible (`npm run build:logo`) :
 * - assets/logo.png (512 × 512, fond transparent) pour le README ;
 * - frontend/public/logo.svg et favicon.svg (copies du SVG source) ;
 * - frontend/public/favicon-32.png et apple-touch-icon.png (180 × 180, fond Écume).
 *
 * Source unique : assets/logo.svg. Rendu SVG → PNG avec @resvg/resvg-js.
 */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(frontendDir, '..');
const source = resolve(repoDir, 'assets/logo.svg');
const publicDir = resolve(frontendDir, 'public');

/** Rend un SVG en PNG carré de `size` pixels. */
function render(svg, size) {
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  return resvg.render().asPng();
}

/** Logo centré sur un fond plein (les icônes iOS ne gèrent pas la transparence). */
function withBackground(svg, background) {
  const inner = svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<title[\s\S]*?<\/title>/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${background}"/>
  <g transform="translate(51.2 51.2) scale(0.8)">${inner}</g>
</svg>`;
}

const svg = await readFile(source, 'utf8');

await writeFile(resolve(repoDir, 'assets/logo.png'), render(svg, 512));
await copyFile(source, resolve(publicDir, 'logo.svg'));
await copyFile(source, resolve(publicDir, 'favicon.svg'));
await writeFile(resolve(publicDir, 'favicon-32.png'), render(svg, 32));
await writeFile(
  resolve(publicDir, 'apple-touch-icon.png'),
  render(withBackground(svg, '#F4F7F7'), 180),
);

console.log(
  'Logo exported: assets/logo.png, public/{logo.svg,favicon.svg,favicon-32.png,apple-touch-icon.png}',
);
