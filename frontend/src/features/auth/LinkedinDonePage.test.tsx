/**
 * Page de retour LinkedIn : chaque code d'erreur que le backend peut
 * renvoyer (contrat, section 4.2) affiche son propre message.
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { LinkedinDonePage } from './LinkedinDonePage';
import { LINKEDIN_ERROR_CODES, linkedinError } from './linkedinErrors';

const BACKEND_CODES = [
  'LINKEDIN_CANCELLED',
  'LINKEDIN_STATE_INVALID',
  'LINKEDIN_ERROR',
  'LINKEDIN_EMAIL_MISSING',
  'CONFLICT',
  'LINKEDIN_DISABLED',
  'LINKEDIN_ALREADY_LINKED',
  'UNAUTHENTICATED',
  'INTERNAL',
];

describe('LinkedIn return page', () => {
  it('has a dedicated message for every code the backend sends', () => {
    expect([...LINKEDIN_ERROR_CODES].sort()).toEqual([...BACKEND_CODES].sort());
    const fallback = linkedinError('UNKNOWN_CODE').text;
    const texts = new Set(BACKEND_CODES.map((code) => linkedinError(code).text));
    expect(texts.size).toBe(BACKEND_CODES.length);
    expect(texts.has(fallback)).toBe(false);
  });

  it('tells a cancelled login apart from a failure', () => {
    renderWithProviders(<LinkedinDonePage />, {
      route: '/auth/linkedin/done?status=error&code=LINKEDIN_CANCELLED',
    });
    expect(
      screen.getByRole('heading', { name: 'Connexion avec LinkedIn annulée.' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Vous avez interrompu la connexion/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Revenir à la connexion' })).toBeInTheDocument();
  });

  it('explains an e-mail already used by another account', () => {
    renderWithProviders(<LinkedinDonePage />, {
      route: '/auth/linkedin/done?status=error&code=CONFLICT&mode=login',
    });
    expect(
      screen.getByRole('heading', { name: 'La connexion avec LinkedIn a échoué.' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/utilise déjà l'adresse e-mail/)).toBeInTheDocument();
  });

  it('keeps a generic message for an unknown code', () => {
    renderWithProviders(<LinkedinDonePage />, {
      route: '/auth/linkedin/done?status=error&code=SOMETHING_NEW&mode=link',
    });
    expect(screen.getByText(/n'a pas abouti/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Revenir aux paramètres' })).toBeInTheDocument();
  });
});
