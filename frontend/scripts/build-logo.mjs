/**
 * Exporte le logo de façon reproductible (`npm run build:logo`) :
 * - assets/logo.png (512 × 512, fond transparent) pour le README ;
 * - frontend/public/logo.svg et favicon.svg (copies du SVG source) ;
 * - frontend/public/favicon-32.png et apple-touch-icon.png (180 × 180, fond Écume) ;
 * - frontend/public/icon-*.png : Hublot sur l'écran d'accueil (manifest.webmanifest) ;
 * - frontend/public/badge-96.png : la silhouette, dans la barre d'un téléphone (sw.js).
 *
 * Sources : assets/logo.svg, et logo-mono.svg pour la silhouette. Rendu SVG → PNG avec
 * @resvg/resvg-js.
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

/** Le logo réduit à 80 %, avec une marge égale tout autour. */
const CENTERED = 'translate(51.2 51.2) scale(0.8)';
/**
 * Android découpe l'icône en rond, en goutte ou en carré : seul un disque au centre, large
 * de 80 %, est toujours visible. Cette place y fait tenir la bulle et sa queue.
 */
const IN_SAFE_ZONE = 'translate(91 83) scale(0.66)';

/** Logo sur un fond plein (les icônes iOS ne gèrent pas la transparence). */
function withBackground(svg, background, place) {
  const inner = svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<title[\s\S]*?<\/title>/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${background}"/>
  <g transform="${place}">${inner}</g>
</svg>`;
}

const FOAM = '#F4F7F7';
const svg = await readFile(source, 'utf8');

await writeFile(resolve(repoDir, 'assets/logo.png'), render(svg, 512));
await copyFile(source, resolve(publicDir, 'logo.svg'));
await copyFile(source, resolve(publicDir, 'favicon.svg'));
await writeFile(resolve(publicDir, 'favicon-32.png'), render(svg, 32));
await writeFile(
  resolve(publicDir, 'apple-touch-icon.png'),
  render(withBackground(svg, FOAM, CENTERED), 180),
);
await writeFile(resolve(publicDir, 'icon-192.png'), render(svg, 192));
await writeFile(resolve(publicDir, 'icon-512.png'), render(svg, 512));
await writeFile(
  resolve(publicDir, 'icon-maskable-512.png'),
  render(withBackground(svg, FOAM, IN_SAFE_ZONE), 512),
);
// Un téléphone n'en garde que la forme, et la peint de sa couleur.
const silhouette = await readFile(resolve(repoDir, 'assets/logo-mono.svg'), 'utf8');
await writeFile(
  resolve(publicDir, 'badge-96.png'),
  render(silhouette.replaceAll('currentColor', '#FFFFFF'), 96),
);

console.log(
  'Logo exported: assets/logo.png, public/{logo.svg,favicon.svg,favicon-32.png,apple-touch-icon.png,icon-*.png,badge-96.png}',
);
