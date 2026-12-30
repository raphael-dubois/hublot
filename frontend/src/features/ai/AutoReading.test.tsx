/**
 * La lecture automatique des annonces, contre le backend simulé : sans clic, une
 * à la fois, et jamais en boucle. Les pauses sont notées sans être attendues.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { Application, SkillsOverview } from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AutoReadingProvider } from './AutoReading';
import { useAutoReading } from './autoReadingContext';
import { AutoReadingStatus } from './AutoReadingStatus';
import { wait } from './tabLock';

vi.mock('./tabLock', async (original) => ({
  ...(await original<typeof import('./tabLock')>()),
  wait: vi.fn(() => Promise.resolve()),
}));

const pauses = () => vi.mocked(wait).mock.calls.map(([ms]) => ms);
/** Entreprises dont l'annonce est partie chez l'IA, dans l'ordre. */
let sent: string[];

const companyOf = (id: unknown) =>
  db().applications.find((application) => application.id === id)?.company ?? '';

function addOffer(company: string, fields: Partial<Application> = {}) {
  return api.post<Application>('/applications', {
    company,
    job_title: 'Développeur',
    offer_text: 'Kubernetes et Docker.',
    ...fields,
  });
}

/** Fait échouer l'IA pour ces entreprises (toutes par défaut). */
function failFor(isConcerned: (company: string) => boolean, status = 503, code?: string) {
  server.use(
    http.post('/api/applications/:id/analyze', ({ params }) => {
      const company = companyOf(params.id);
      if (!isConcerned(company)) return undefined;
      sent.push(company);
      const error = { code: code ?? 'AI_PROVIDER_ERROR', message: 'En panne.', details: null };
      return HttpResponse.json({ error }, { status });
    }),
  );
}

function StartButton() {
  const { start, waiting } = useAutoReading();
  return <button onClick={start}>Lire ({waiting.length})</button>;
}

function open(route = '/app') {
  return renderWithProviders(
    <AutoReadingProvider>
      <AutoReadingStatus />
      <StartButton />
    </AutoReadingProvider>,
    { route },
  );
}

const unread = async () => (await api.get<SkillsOverview>('/skills')).offers_todo;
/** Laisse le temps à une lecture de trop de se produire. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));

beforeEach(async () => {
  localStorage.clear();
  vi.mocked(wait).mockClear();
  sent = [];
  await loginAsDemo();
  server.use(
    http.post('/api/applications/:id/analyze', ({ params }) => {
      sent.push(companyOf(params.id));
    }),
  );
});

describe('automatic reading', () => {
  it('reads every open offer without a click, one at a time', async () => {
    let running = 0;
    let together = 0;
    server.use(
      http.post('/api/applications/:id/analyze', async () => {
        running += 1;
        together = Math.max(together, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        running -= 1;
      }),
    );
    await addOffer('Nordlys');
    await addOffer('Ancienne', { status: 'rejected' });
    open();

    expect(await screen.findByText('Hublot AI lit une annonce')).toBeInTheDocument();
    expect(await screen.findByText('Vos annonces sont lues.')).toBeInTheDocument();
    expect(sent.sort()).toEqual(['Nordlys', 'Océane Logistique']);
    expect(together).toBe(1);
    expect(await unread()).toBe(0);
    // La clé gratuite n'accepte que quelques appels par minute.
    expect(pauses()[0]).toBeGreaterThanOrEqual(5_000);
    expect(screen.queryByText('Hublot AI lit une annonce')).not.toBeInTheDocument();
  });

  it('starts with the offer on screen', async () => {
    const viewed = await addOffer('Nordlys');
    db().applications.find((a) => a.id === viewed.id)!.updated_at = '2020-01-01T00:00:00Z';
    open(`/app/applications/${viewed.id}`);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toBe('Nordlys');
  });

  it('sends nothing when it is turned off, until the person asks', async () => {
    await api.patch('/ai/settings', { auto_analysis: false });
    const { user, queryClient } = open();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await settle();
    expect(sent).toEqual([]);

    await user.click(screen.getByRole('button', { name: /^Lire/ }));
    await waitFor(() => expect(sent).toEqual(['Océane Logistique']));
    // L'accord valait pour les annonces du moment, pas pour les suivantes.
    await addOffer('Nordlys');
    await queryClient.invalidateQueries();
    await settle();
    expect(sent).toEqual(['Océane Logistique']);
  });

  it('sends nothing without a Gemini key', async () => {
    db().settings.mockMode = false;
    const { queryClient } = open();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await settle();
    expect(sent).toEqual([]);
  });

  it('stops at once when Google refuses the key', async () => {
    await addOffer('Nordlys');
    failFor(() => true, 400, 'AI_KEY_INVALID');
    open();
    expect(await screen.findByRole('link', { name: 'Vérifier ma clé' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
    await settle();
    expect(sent).toHaveLength(1);
  });

  it('goes on with the others when one offer fails, and tries it twice a day', async () => {
    await addOffer('Nordlys');
    await addOffer('Boréal');
    failFor((company) => company === 'Nordlys');
    const visit = open();
    await waitFor(() => expect(sent).toHaveLength(4));
    await settle();
    expect(sent.filter((company) => company === 'Nordlys')).toHaveLength(2);
    expect(await unread()).toBe(1);
    // Rien ne dit plus que Hublot travaille.
    expect(screen.queryByText('Hublot AI lit une annonce')).not.toBeInTheDocument();

    // Une nouvelle visite n'y revient pas : la journée n'est pas finie.
    visit.unmount();
    open();
    await settle();
    expect(sent).toHaveLength(4);
  });

  it('slows down, then gives up after three failures in a row', async () => {
    for (const company of ['Nordlys', 'Boréal', 'Marée']) await addOffer(company);
    failFor(() => true);
    const { user } = open();
    const resume = await screen.findByRole('button', { name: 'Reprendre la lecture' });
    expect(screen.getByText('Hublot AI ne répond pas.')).toBeInTheDocument();
    await settle();
    expect(sent).toHaveLength(3);
    expect(pauses()).toEqual([30_000, 60_000]);

    server.resetHandlers();
    await user.click(resume);
    await waitFor(async () => expect(await unread()).toBe(0));
  });

  it('does not count a network failure against the offer', async () => {
    server.use(http.post('/api/applications/:id/analyze', () => HttpResponse.error()));
    const visit = open();
    await screen.findByRole('button', { name: 'Reprendre la lecture' });
    visit.unmount();
    server.resetHandlers();
    open();
    await waitFor(async () => expect(await unread()).toBe(0));
  });

  it('never reads an offer twice when two tabs are open', async () => {
    await addOffer('Nordlys');
    open();
    open();
    await waitFor(async () => expect(await unread()).toBe(0), { timeout: 4_000 });
    await settle();
    expect(sent.sort()).toEqual(['Nordlys', 'Océane Logistique']);
  });
});
