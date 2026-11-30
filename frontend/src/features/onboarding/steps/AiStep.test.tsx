/**
 * Tests de l'étape « Votre IA » de l'onboarding : les trois cartes, le
 * quota de l'IA Hublot, l'IA locale désactivée sur le web, et la clé
 * Gemini testée par le serveur au moment de l'enregistrement.
 */
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../mocks/db';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import { AiStep } from './AiStep';

const VALID_KEY = `AIza${'x'.repeat(35)}`;

beforeEach(async () => {
  await loginAsDemo();
});

describe('AiStep', () => {
  it('offers the Hublot AI with its daily quota and disables the local AI on the web', async () => {
    renderWithProviders(<AiStep />);

    const hublot = await screen.findByRole('radio', { name: /IA Hublot/ });
    expect(hublot).toBeChecked();
    expect(await screen.findByText(/30 requêtes par jour/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /IA locale/ })).toBeDisabled();
    expect(screen.getByText("Bientôt sur l'app Windows & macOS")).toBeInTheDocument();
    expect(screen.getByText(/mode démo/)).toBeInTheDocument();
  });

  it('shows the server refusal under the key field', async () => {
    const { user } = renderWithProviders(<AiStep />);

    await user.click(await screen.findByRole('radio', { name: /Ma clé Gemini/ }));
    await user.type(screen.getByLabelText('Votre clé Gemini'), 'pas-une-cle');
    await user.click(screen.getByRole('button', { name: 'Tester et enregistrer la clé' }));

    expect(await screen.findByText(/Google a refusé cette clé/)).toBeInTheDocument();
    expect(screen.getByLabelText('Votre clé Gemini')).toHaveAttribute('aria-invalid', 'true');
  });

  it('saves a valid key and only shows its last four characters', async () => {
    const { user } = renderWithProviders(<AiStep />);

    await user.click(await screen.findByRole('radio', { name: /Ma clé Gemini/ }));
    await user.type(screen.getByLabelText('Votre clé Gemini'), VALID_KEY);
    await user.click(screen.getByRole('button', { name: 'Tester et enregistrer la clé' }));

    expect(await screen.findByText(/Clé enregistrée, se terminant par/)).toBeInTheDocument();
    expect(screen.getAllByText('xxxx').length).toBeGreaterThan(0);
    expect(screen.queryByDisplayValue(VALID_KEY)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(Object.values(db().ai).some((a) => a.provider === 'own_key')).toBe(true),
    );
  });
});
