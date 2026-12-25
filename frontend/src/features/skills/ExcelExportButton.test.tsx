/** Export Excel : le fichier est téléchargé sous son nom, ou l'erreur s'affiche. */
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, expect, it, vi } from 'vitest';
import { server } from '../../mocks/node';
import { saveFile } from '../../platform';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ExcelExportButton } from './ExcelExportButton';

vi.mock('../../platform', async (original) => ({
  ...(await original<typeof import('../../platform')>()),
  saveFile: vi.fn(),
}));

beforeEach(async () => {
  vi.mocked(saveFile).mockClear();
  await loginAsDemo();
});

it('downloads the file under its own name', async () => {
  const { user } = renderWithProviders(<ExcelExportButton variant="secondary" />);
  await user.click(screen.getByRole('button', { name: 'Exporter en Excel' }));
  expect(await screen.findByText('Export Excel téléchargé.')).toBeInTheDocument();
  const [[file, name]] = vi.mocked(saveFile).mock.calls as [[Blob, string]];
  expect(name).toBe('hublot-competences.xlsx');
  expect(file.size).toBeGreaterThan(0);
});

it('says why nothing was downloaded, and lets the person try again', async () => {
  server.use(
    http.get('/api/skills/export', () =>
      HttpResponse.json(
        { error: { code: 'RATE_LIMITED', message: 'Patientez un instant.', details: null } },
        { status: 429 },
      ),
    ),
  );
  const { user } = renderWithProviders(<ExcelExportButton variant="secondary" />);
  await user.click(screen.getByRole('button', { name: 'Exporter en Excel' }));
  expect(await screen.findByText('Patientez un instant.')).toBeInTheDocument();
  expect(saveFile).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Exporter en Excel' })).toBeEnabled();
});
