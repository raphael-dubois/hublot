/**
 * La page d'accord : elle montre d'où vient la demande, n'enregistre rien avant la
 * réponse, puis renvoie le navigateur chez l'agent.
 */
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { AgentList } from '../../api/types';
import { leaveTo } from '../../lib/navigation';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AcceptAgentPage } from './AcceptAgentPage';

vi.mock('../../lib/navigation', async (original) => ({
  ...(await original<typeof import('../../lib/navigation')>()),
  leaveTo: vi.fn(),
}));

beforeEach(async () => {
  await loginAsDemo();
});

afterEach(() => {
  vi.mocked(leaveTo).mockClear();
});

const open = (request?: string) =>
  renderWithProviders(<AcceptAgentPage />, {
    route: `/app/agents/accept${request === undefined ? '' : `?request=${request}`}`,
  });
const agents = async () => (await api.get<AgentList>('/agents')).items;
const accept = () => screen.findByRole('button', { name: 'Laisser entrer Claude' });

describe('AcceptAgentPage', () => {
  it('lets Claude in with the name and the rights the person chose', async () => {
    const { user } = open('demo-claude');
    const button = await accept();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Laisser entrer Claude ?');
    expect(screen.getByText('claude.ai')).toBeInTheDocument();
    expect(await screen.findByText('Pour le compte alex@example.com.')).toBeInTheDocument();
    expect(await agents()).toEqual([]);

    expect(
      screen.getByText(/^Cet agent veut lire vos offres et vous laisser des mots\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Vous laisser des mots' })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Lire votre profil et vos candidatures' }));
    // Celui-là, personne ne l'allume à la place de la personne.
    expect(screen.getByRole('switch', { name: 'Vous proposer des recherches' })).not.toBeChecked();
    const name = screen.getByLabelText('Son nom dans Hublot');
    await user.clear(name);
    await user.type(name, 'Tri du matin');
    await user.click(button);

    expect(await screen.findByText('Tri du matin peut entrer.')).toBeInTheDocument();
    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(
      'https://claude.ai/api/mcp/auth_callback?code=demo',
    );
    expect(await agents()).toMatchObject([
      {
        name: 'Tri du matin',
        host: 'claude.ai',
        can_read_profile: false,
        can_write: true,
        can_propose_searches: false,
      },
    ]);
  });

  it('sends the refusal back and keeps nothing', async () => {
    const { user } = open('demo-claude');
    await accept();
    await user.click(screen.getByRole('button', { name: 'Refuser' }));
    expect(await screen.findByText('Demande refusée.')).toBeInTheDocument();
    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(
      'https://claude.ai/api/mcp/auth_callback?error=access_denied',
    );
    expect(await agents()).toEqual([]);
  });

  it('starts from what the person chose last time', async () => {
    await api.post('/agents/requests/accept', {
      request: 'demo-claude',
      name: 'Mon Claude',
      can_read_profile: true,
      can_propose_searches: true,
    });
    open('demo-claude');
    expect(await screen.findByLabelText('Son nom dans Hublot')).toHaveValue('Mon Claude');
    expect(screen.getByRole('switch', { name: 'Vous laisser des mots' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /^Lire votre profil/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Vous proposer des recherches' })).toBeChecked();
    expect(screen.getByText(/^Vous l'avez déjà laissé entrer/)).toBeInTheDocument();
  });

  it('warns about a program that nobody can identify', async () => {
    open('demo-local');
    expect(await screen.findByText(/^Hublot ne peut pas vérifier lequel/)).toBeInTheDocument();
  });

  it.each([
    [undefined, "Cette page s'ouvre depuis votre agent."],
    ['too-old', "Cette demande n'est plus valable."],
  ])('says what to do without a valid request (%s)', async (request, title) => {
    open(request);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir mes agents' })).toHaveAttribute(
      'href',
      '/app/settings?section=agents',
    );
  });

  it('stays open when the answer cannot be sent', async () => {
    const { user } = open('demo-claude');
    const button = await accept();
    server.use(
      http.post('/api/agents/requests/accept', () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Certains champs sont invalides.',
              details: { name: "Vous avez déjà 10 agents : coupez-en un d'abord." },
            },
          },
          { status: 422 },
        ),
      ),
    );
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Vous avez déjà 10 agents');
    expect(leaveTo).not.toHaveBeenCalled();
    await waitFor(() => expect(button).toBeEnabled());
  });
});
