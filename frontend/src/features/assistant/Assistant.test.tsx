/**
 * Hublot dans la coque : orbe repliée ou colonne selon la largeur, question
 * et réponse en flux, historique gardé sur le compte, état sans clé Gemini.
 */
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../components/AppShell';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';

function stubWideScreen(wide: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: wide && query.includes('min-width: 100rem'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(async () => {
  window.localStorage.clear();
  db().settings.mockMode = true;
  await loginAsDemo();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Hublot, the assistant', () => {
  it('opens from the orb, answers piece by piece and keeps the conversation', async () => {
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });

    await user.click(await screen.findByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    const dialog = screen.getByRole('dialog', { name: 'Hublot AI' });
    expect(within(dialog).getByText(/Hublot AI voit cette page/)).toHaveTextContent(
      "Hublot AI voit cette page : Aujourd'hui. Vos notes privées restent hors de sa vue.",
    );
    const box = within(dialog).getByRole('textbox', { name: 'Écrire à Hublot AI' });
    expect(box).toHaveFocus();

    await user.type(box, 'Par quoi commencer ?{Enter}');
    expect(box).toHaveValue('');
    expect(await within(dialog).findByText('Par quoi commencer ?')).toBeInTheDocument();
    expect(
      await within(dialog).findByText(/Ceci est une réponse de démonstration/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Relancez les candidatures envoyées/).tagName).toBe('LI');
    // L'orbe est décorative : la réponse est annoncée en texte.
    expect(await screen.findByText(/^Hublot AI a répondu : Bonjour Alex\./)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Voir mes conversations' }));
    expect(
      await within(dialog).findByRole('button', { name: /^Par quoi commencer/ }),
    ).toHaveAttribute('aria-current', 'true');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" })).toHaveFocus();
  });

  it('starts from a suggestion that fits the page', async () => {
    const { user } = renderWithProviders(<AppShell />, { route: '/app/journal' });
    await user.click(await screen.findByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    await user.click(screen.getByRole('button', { name: /Qu'est-ce qui fait une note utile/ }));
    expect(
      await within(screen.getByRole('dialog')).findByText(/Une note utile raconte une situation/),
    ).toBeInTheDocument();
  });

  it('takes the right-hand column on a wide screen and remembers when it is folded', async () => {
    stubWideScreen(true);
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });

    const column = await screen.findByRole('complementary', { name: "Hublot AI, l'assistant" });
    expect(within(column).getByText('Bonjour Alex.')).toBeInTheDocument();

    await user.click(within(column).getByRole('button', { name: 'Replier Hublot AI' }));
    expect(screen.queryByRole('complementary', { name: "Hublot AI, l'assistant" })).toBeNull();
    expect(window.localStorage.getItem('hublot.assistant.docked')).toBe('false');

    await user.click(screen.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    expect(screen.getByRole('textbox', { name: 'Écrire à Hublot AI' })).toHaveFocus();
  });

  it('asks for a Gemini key instead of offering to write', async () => {
    db().settings.mockMode = false;
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });
    await user.click(await screen.findByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));

    expect(await screen.findByRole('link', { name: 'Ajouter ma clé Gemini' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
    expect(screen.queryByRole('textbox', { name: 'Écrire à Hublot AI' })).toBeNull();
  });

  it('shows a failed answer with a way to try again, then sets the question aside', async () => {
    server.use(
      http.post(
        '/api/assistant/messages',
        () =>
          new HttpResponse(
            'event: error\ndata: {"error":{"code":"AI_PROVIDER_ERROR","message":"Gemini ne répond pas pour le moment."}}\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });
    await user.click(await screen.findByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    await user.type(screen.getByRole('textbox', { name: 'Écrire à Hublot AI' }), 'Bonjour{Enter}');

    expect(await screen.findByText('Gemini ne répond pas pour le moment.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retirer ma question' }));
    expect(screen.queryByText('Bonjour', { selector: 'li' })).toBeNull();
    expect(screen.getByText('Bonjour Alex.')).toBeInTheDocument();
  });

  it('deletes a conversation from the history', async () => {
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });
    await user.click(await screen.findByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    await user.type(screen.getByRole('textbox', { name: 'Écrire à Hublot AI' }), 'Relances{Enter}');
    await within(screen.getByRole('dialog')).findByText(/Ceci est une réponse de démonstration/);

    await user.click(screen.getByRole('button', { name: 'Voir mes conversations' }));
    await user.click(
      await screen.findByRole('button', { name: 'Supprimer la conversation « Relances »' }),
    );
    await user.click(screen.getByRole('button', { name: 'Supprimer la conversation' }));

    expect(
      await screen.findByText('Vos conversations avec Hublot AI apparaîtront ici.'),
    ).toBeInTheDocument();
    expect(db().assistantConversations).toEqual([]);
    expect(db().assistantMessages).toEqual([]);
  });
});
