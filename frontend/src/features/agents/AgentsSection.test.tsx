/**
 * La section « Agents » : ce que chaque connexion rapide ouvre et laisse à faire, la clé
 * montrée une seule fois, et la coupure d'un agent sans toucher aux autres.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { AgentList, IssuedKey, Paginated, SearchProposal } from '../../api/types';
import { db } from '../../mocks/db';
import { propose } from '../../mocks/features/searchProposals';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AgentsSection } from './AgentsSection';

const ADDRESS = 'https://hublot.example.com/mcp';

beforeEach(async () => {
  await loginAsDemo();
});

/** Laisse entrer Claude, comme sur la page d'accord. */
const acceptClaude = () =>
  api.post('/agents/requests/accept', { request: 'demo-claude', can_read_profile: true });
const createKey = (name: string) => api.post<IssuedKey>('/agents', { name });
const list = () => api.get<AgentList>('/agents');

const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('AgentsSection', () => {
  it('opens Claude with everything filled in, then says what is left', async () => {
    const { user } = renderWithProviders(<AgentsSection />);
    expect(await screen.findByText("Aucun agent n'a accès à votre compte.")).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Ajouter à Claude (nouvel onglet)' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute(
      'href',
      expect.stringContaining('connectorUrl=https%3A%2F%2Fhublot.example.com%2Fmcp'),
    );
    expect(screen.queryByRole('list', { name: 'Relier Claude' })).toBeNull();

    link.addEventListener('click', (event) => event.preventDefault());
    await user.click(link);
    const steps = screen.getByRole('list', { name: 'Relier Claude' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Claude' })).toHaveFocus();
  });

  it('copies the address for ChatGPT, and keeps it at hand', async () => {
    const { user } = renderWithProviders(<AgentsSection />);
    const link = await screen.findByRole('link', { name: /^Copier et ouvrir ChatGPT/ });
    expect(link).toHaveAttribute('href', 'https://chatgpt.com/plugins');
    link.addEventListener('click', (event) => event.preventDefault());
    await user.click(link);
    expect(await screen.findByText('Adresse copiée.')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(ADDRESS);
    const steps = screen.getByRole('list', { name: 'Relier ChatGPT' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(within(steps).getByText(ADDRESS)).toBeInTheDocument();
  });

  it('still shows the address when the browser refuses to copy', async () => {
    const { user } = renderWithProviders(<AgentsSection />);
    const link = await screen.findByRole('link', { name: /^Copier et ouvrir ChatGPT/ });
    link.addEventListener('click', (event) => event.preventDefault());
    const denied = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error());
    await user.click(link);
    await user.click(button("Copier l'adresse"));
    expect(await screen.findByText(/^Votre navigateur refuse la copie/)).toBeInTheDocument();
    expect(screen.queryByText('Adresse copiée.')).toBeNull();
    denied.mockRestore();
  });

  it('prepares a message and a key for Muse', async () => {
    const { user } = renderWithProviders(<AgentsSection />);
    await user.click(await screen.findByRole('button', { name: 'Préparer pour Muse' }));
    expect(await screen.findByRole('heading', { name: 'Tout est prêt pour Muse' })).toHaveFocus();
    const message = screen.getByText(/^Crée un connecteur personnalisé nommé Hublot/);
    expect(message).toHaveTextContent(ADDRESS);
    expect(message).not.toHaveTextContent('hublot_');
    expect(screen.getByText(/^hublot_/)).toBeInTheDocument();

    // Muse peut laisser des mots ; le profil attend que la personne le veuille.
    expect(await screen.findByRole('switch', { name: 'Vous laisser des mots' })).toBeChecked();
    const profile = await screen.findByRole('switch', {
      name: 'Lire votre profil et vos candidatures',
    });
    expect(profile).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Vous proposer des recherches' })).not.toBeChecked();

    await user.click(button("C'est fait"));
    expect(screen.queryByText(/^hublot_/)).toBeNull();
    expect(screen.getByText(/^Entre avec une clé d'accès, créée le/)).toBeInTheDocument();
  });

  it('gives any other agent the address, or a key with a name', async () => {
    const { user } = renderWithProviders(<AgentsSection />);
    await user.click(await screen.findByRole('button', { name: "Voir l'adresse" }));
    expect(screen.getByText(ADDRESS)).toBeInTheDocument();
    await user.click(button("Créer une clé d'accès"));
    const name = screen.getByLabelText("Le nom de l'agent");
    expect(name).toHaveFocus();
    await user.click(button('Créer la clé'));
    expect(screen.getByText('Donnez un nom à cet agent.')).toBeInTheDocument();

    await user.type(name, 'Ada{Enter}');
    expect(await screen.findByRole('heading', { name: "Voici la clé d'Ada" })).toHaveFocus();
    const shown = screen.getByText(/^hublot_/).textContent;
    await user.click(button('Copier la clé'));
    expect(await navigator.clipboard.readText()).toBe(shown);
    expect(JSON.stringify(await list())).not.toContain(shown);
  });

  it('says so when ten agents are already in', async () => {
    for (let i = 0; i < 10; i += 1) await createKey(`Agent ${i}`);
    const { user } = renderWithProviders(<AgentsSection />);
    await user.click(await screen.findByRole('button', { name: 'Connecter un autre agent' }));
    await user.click(button('Préparer pour Muse'));
    expect(
      await screen.findByText("Vous avez déjà 10 agents : coupez-en un d'abord."),
    ).toBeInTheDocument();
  });

  it('only offers a local agent to a Hublot that is not online', async () => {
    server.use(
      http.get('/api/agents', () =>
        HttpResponse.json({ items: [], total: 0, server_url: 'http://localhost:5173/mcp' }),
      ),
    );
    renderWithProviders(<AgentsSection />);
    expect(await screen.findByText(/^Claude, ChatGPT et Muse passent par Internet/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /Claude/ })).toBeNull();
    expect(button("Voir l'adresse")).toBeInTheDocument();
  });

  it('shows the visits of an agent, and lets the person change its rights and its name', async () => {
    await acceptClaude();
    const [claude] = db().agents ?? [];
    claude!.visits = [
      { started_at: new Date().toISOString(), ended_at: '', offers: 14, words: 0 },
      { started_at: '2026-12-03T07:02:00Z', ended_at: '', offers: 0, words: 0 },
    ];
    const { user } = renderWithProviders(<AgentsSection />);
    expect(await screen.findByText('14 offres lues')).toBeInTheDocument();
    expect(screen.getByText(/^Demande venue de claude\.ai, acceptée le/)).toBeInTheDocument();
    // Un seul agent : ses réglages sont déjà ouverts.
    expect(screen.queryByRole('button', { name: /^Régler/ })).toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Lire votre profil et vos candidatures' }));
    await waitFor(async () => expect((await list()).items[0]?.can_read_profile).toBe(false));

    const leaves = screen.getByRole('switch', { name: 'Vous laisser des mots' });
    expect(leaves).not.toBeChecked();
    await user.click(leaves);
    await waitFor(async () => expect((await list()).items[0]?.can_write).toBe(true));
    expect((await list()).items[0]?.can_read_profile).toBe(false);

    const name = screen.getByLabelText('Son nom dans Hublot');
    expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
    await user.clear(name);
    await user.type(name, 'Tri du matin{Enter}');
    expect(await screen.findByRole('heading', { name: 'Tri du matin' })).toBeInTheDocument();

    // Reconnu à son site, même renommé.
    await user.click(button('Connecter un autre agent'));
    expect(screen.queryByRole('link', { name: /^Ajouter à Claude/ })).toBeNull();
    expect(screen.getByText('Déjà connecté.')).toBeInTheDocument();
  });

  it('lets the person turn proposals on, then shows what they accepted', async () => {
    await api.post('/job-searches', {
      query: 'Développeur backend',
      place: 'Lyon',
      contract_type: null,
      posted_within_days: 30,
      sites: [],
    });
    await acceptClaude();
    const { user, unmount } = renderWithProviders(<AgentsSection />);
    const proposes = await screen.findByRole('switch', { name: 'Vous proposer des recherches' });
    expect(proposes).not.toBeChecked();
    await user.click(proposes);
    await waitFor(async () => expect((await list()).items[0]?.can_propose_searches).toBe(true));
    expect(screen.queryByText("Les recherches qu'il a réglées")).toBeNull();
    unmount();

    propose(db().agents![0]!);
    const [proposal] = (await api.get<Paginated<SearchProposal>>('/agents/proposals')).items;
    await api.post(`/agents/proposals/${proposal!.id}/accept`);
    renderWithProviders(<AgentsSection />);
    expect(await screen.findByText("Les recherches qu'il a réglées")).toBeInTheDocument();
    expect(screen.getByText(/^Changement accepté aujourd'hui à/)).toBeInTheDocument();
    // L'ancien réglage reste lisible.
    expect(screen.getByText(/^30.jours$/)).toBeInTheDocument();
    expect(screen.getByText(/^7.jours$/)).toBeInTheDocument();
  });

  it('cuts one agent and leaves the others alone', async () => {
    await acceptClaude();
    await createKey('Ada');
    const { user } = renderWithProviders(<AgentsSection />);
    const open = await screen.findByRole('button', { name: 'Régler Ada' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    await user.click(open);
    expect(button('Fermer Ada')).toHaveAttribute('aria-expanded', 'true');

    await user.click(button("Couper l'accès d'Ada"));
    const dialog = screen.getByRole('dialog', { name: "Couper l'accès d'Ada ?" });
    await user.click(within(dialog).getByRole('button', { name: "Couper l'accès" }));
    expect(
      await screen.findByRole('heading', { name: "Ada n'a plus accès à votre compte." }),
    ).toBeInTheDocument();
    expect(button("Couper l'accès de Claude")).toBeInTheDocument();

    await user.click(button('Retirer de la liste : Ada'));
    await waitFor(() => expect(screen.queryByText(/^Ada/)).toBeNull());
    expect((await list()).total).toBe(1);
  });
});
