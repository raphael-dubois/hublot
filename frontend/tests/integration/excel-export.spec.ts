/**
 * Export Excel contre le vrai backend : le fichier reçu est un vrai classeur à
 * cinq feuilles. Leur contenu est vérifié par les tests de l'API.
 */
import { readFile } from 'node:fs/promises';
import { api, expect, registerAndOnboard, test } from './helpers';

test('one click gives a real workbook', async ({ page }) => {
  await registerAndOnboard(page);
  await api(page, 'post', '/api/applications', {
    company: 'Nordlys',
    job_title: 'Développeuse plateforme',
    status: 'applied',
    applied_at: '2026-12-01',
  });
  await page.goto('/app/skills');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter en Excel' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('hublot-competences.xlsx');

  // Un classeur est une archive zip, où les noms des fichiers se lisent.
  const file = await readFile(await download.path(), 'latin1');
  expect(file.startsWith('PK')).toBe(true);
  expect(file).toContain('xl/worksheets/sheet5.xml');
  expect(file).not.toContain('xl/worksheets/sheet6.xml');
  await expect(page.getByRole('status').getByText('Export Excel téléchargé.')).toBeVisible();
});
