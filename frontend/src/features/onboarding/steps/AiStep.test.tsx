/**
 * Tests de l'étape « Votre IA » de l'onboarding : le guide en trois étapes
 * pour créer et ajouter sa clé Gemini, la clé testée par le serveur au
 * moment de l'enregistrement, puis le rappel sobre une fois la clé ajoutée.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../mocks/db';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import { AiStep } from './AiStep';

const VALID_KEY = `AIza${'x'.repeat(35)}`;

beforeEach(async () => {
  await loginAsDemo();
});

function stepItems() {
  const list = screen.getByRole('list', { name: 'Créer et ajouter votre clé Gemini' });
  return within(list).getAllByRole('listitem');
}

describe('AiStep', () => {
  it('guides the key creation in three steps, starting with Google AI Studio', async () => {
    const { user } = renderWithProviders(<AiStep />);

    const studio = await screen.findByRole('link', { name: /Ouvrir Google AI Studio/ });
    expect(studio).toHaveAttribute('href', 'https://aistudio.google.com/app/apikey');
    expect(studio).toHaveAttribute('target', '_blank');
    expect(stepItems()).toHaveLength(3);
    expect(stepItems()[0]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText(/mode démo/i)).toBeInTheDocument();

    await user.click(studio);
    expect(stepItems()[1]).toHaveAttribute('aria-current', 'step');

    await user.type(screen.getByLabelText('Votre clé Gemini'), 'AIza');
    expect(stepItems()[2]).toHaveAttribute('aria-current', 'step');
  });

  it('shows the server refusal under the key field', async () => {
    const { user } = renderWithProviders(<AiStep />);

    await user.type(await screen.findByLabelText('Votre clé Gemini'), 'pas-une-cle');
    await user.click(screen.getByRole('button', { name: 'Ajouter ma clé Gemini' }));

    expect(await screen.findByText(/Google a refusé cette clé/)).toBeInTheDocument();
    expect(screen.getByLabelText('Votre clé Gemini')).toHaveAttribute('aria-invalid', 'true');
  });

  it('saves a valid key with Enter and only shows its last four characters', async () => {
    const { user } = renderWithProviders(<AiStep />);

    await user.type(await screen.findByLabelText('Votre clé Gemini'), `${VALID_KEY}{Enter}`);

    expect(await screen.findByText(/Votre clé Gemini est enregistrée/)).toBeInTheDocument();
    expect(screen.getAllByText('xxxx').length).toBeGreaterThan(0);
    expect(screen.queryByDisplayValue(VALID_KEY)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(Object.values(db().ai).some((a) => a.api_key === VALID_KEY)).toBe(true),
    );
  });

  it('deletes the saved key and brings the guide back', async () => {
    const { user } = renderWithProviders(<AiStep />);

    await user.type(await screen.findByLabelText('Votre clé Gemini'), `${VALID_KEY}{Enter}`);
    await user.click(await screen.findByRole('button', { name: 'Supprimer ma clé' }));

    expect(
      await screen.findByRole('link', { name: /Ouvrir Google AI Studio/ }),
    ).toBeInTheDocument();
    expect(Object.values(db().ai).every((a) => a.api_key === null)).toBe(true);
  });
});
