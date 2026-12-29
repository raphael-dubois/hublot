import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const OUT = 'captures';
mkdirSync(OUT, { recursive: true });
const SIZES = {
  ordi: { width: 1440, height: 900 },
  tel: { width: 390, height: 844 },
} as const;

/** Où en est la pointe de la ligne, et combien de soleils sont levés. */
const state = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<SVGPathElement>('[data-part="ink"] path')];
    const seen = all.filter((path) => getComputedStyle(path).visibility === 'visible');
    const dash = (path: SVGPathElement) => parseFloat(getComputedStyle(path).strokeDasharray);
    const total = all.reduce((sum, path) => sum + path.getTotalLength(), 0);
    const drawn = seen.reduce((sum, path) => sum + dash(path), 0);
    const ink = seen.at(-1) ?? all[0]!;
    const tip = ink.getPointAtLength(seen.length ? dash(ink) : 0);
    const top = ink.ownerSVGElement!.getBoundingClientRect().top;
    return {
      scroll: Math.round(scrollY),
      drawn: Math.round((drawn / total) * 100),
      tipInView: Math.round(((tip.y + top) / innerHeight) * 100),
      suns: document.querySelectorAll('circle[data-part="sun"][data-up]').length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

for (const scheme of ['light', 'dark'] as const)
  for (const device of ['ordi', 'tel'] as const) {
    test(`fixe ${scheme} ${device}`, async ({ page, browserName }) => {
      await page.setViewportSize(SIZES[device]);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: scheme });
      await page.goto('/');
      await expect(page.locator('[data-part="ink"]')).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const name = `${OUT}/${browserName}-${scheme}-${device}`;
      await page.screenshot({ path: `${name}-haut.png` });
      await page.screenshot({ path: `${name}-page.png`, fullPage: true });
      expect((await state(page)).overflow).toBe(0);
    });
  }

for (const device of ['ordi', 'tel'] as const)
  test(`mouvement ${device}`, async ({ page, browserName }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(SIZES[device]);
    await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('[data-part="ink"]')).toBeAttached();
    const name = `${OUT}/${browserName}-mouvement-${device}`;
    const log: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      log.push(await state(page));
      await page.screenshot({ path: `${name}-0${i}.png` });
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(1500);
    // Défilement régulier, image par image, avec la durée de chaque image.
    const frames = await page.evaluate(async () => {
      const end = document.documentElement.scrollHeight - innerHeight;
      const times: number[] = [];
      let last = performance.now();
      while (scrollY < end - 1) {
        window.scrollBy({ top: 14, behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        times.push(now - last);
        last = now;
        if (times.length > 3000) break;
      }
      times.sort((a, b) => a - b);
      const at = (q: number) => Math.round(times[Math.floor((times.length - 1) * q)]! * 10) / 10;
      return { images: times.length, mediane: at(0.5), p95: at(0.95), max: at(1) };
    });
    // Puis des arrêts sur image, en repartant du haut d'une page neuve.
    await page.reload();
    await expect(page.locator('[data-part="ink"]')).toBeAttached();
    const height = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let i = 1; i <= 10; i++) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), (height * i) / 10);
      await page.waitForTimeout(250);
      log.push(await state(page));
      if (i % 2 === 0) await page.screenshot({ path: `${name}-${i + 10}.png` });
    }
    await page.waitForTimeout(3000);
    log.push(await state(page));
    await page.screenshot({ path: `${name}-fin.png` });
    writeFileSync(`${name}.json`, JSON.stringify({ frames, log, errors }, null, 1));
    expect(errors).toEqual([]);
  });

/** Le coût de la ligne : même défilement, avec elle, immobile, puis sans elle. */
for (const variant of ['avec', 'immobile', 'sans'] as const)
  test(`cout ${variant}`, async ({ page, browserName }) => {
    await page.setViewportSize(SIZES.ordi);
    await page.emulateMedia({
      reducedMotion: variant === 'immobile' ? 'reduce' : 'no-preference',
      colorScheme: 'light',
    });
    await page.goto('/');
    await expect(page.locator('[data-part="ink"]')).toBeAttached();
    if (variant === 'sans')
      await page.addStyleTag({ content: 'svg:has([data-part=ink]){display:none}' });
    await page.waitForTimeout(2500);
    const frames = await page.evaluate(async () => {
      const end = document.documentElement.scrollHeight - innerHeight;
      const times: number[] = [];
      let last = performance.now();
      while (scrollY < end - 1 && times.length < 400) {
        window.scrollBy({ top: 20, behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        times.push(now - last);
        last = now;
      }
      times.sort((a, b) => a - b);
      const at = (q: number) => Math.round(times[Math.floor((times.length - 1) * q)]!);
      return [times.length, at(0.5), at(0.95), at(1)];
    });
    console.log(`COUT ${browserName} ${variant} images/mediane/p95/max ${frames.join(' ')}`);
  });

test('anneau', async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const gap = await page.evaluate(() => {
    const ink = document.querySelector<SVGPathElement>('[data-part="trace"]')!;
    const end = ink.getPointAtLength(ink.getTotalLength());
    const links = document.querySelectorAll('main a');
    const box = [...links].filter((a) => a.textContent === 'Créer mon compte').at(-1)!
      .getBoundingClientRect();
    const left = ink.ownerSVGElement!.getBoundingClientRect().left;
    return end.x + left - (box.x + box.height / 2);
  });
  console.log(`ANNEAU ${browserName} ecart ${gap.toFixed(1)} px`);
});
