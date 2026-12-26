/**
 * Page Offres : la recherche partie du profil, la lecture surlignée, ce que l'on
 * fait d'une offre, les nouvelles, une panne du service et un compte sans accès.
 * Sans `matchMedia`, l'annonce s'ouvre dans un panneau, comme au téléphone.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { Application, JobSearch, Paginated, Priority } from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { OffersPage } from './OffersPage';

const criteria = {
  query: 'Développeur backend',
  place: 'Lyon',
  town_code: null,
  radius_km: null,
  contract_type: null,
  posted_within_days: 30,
  sites: [],
};
const open = (route = '/app/offers') => renderWithProviders(<OffersPage />, { route });
const answer = () => screen.findByText(/répondent à votre recherche/);
/** Entreprises de la liste, de haut en bas. */
const companies = () =>
  screen
    .getAllByRole('listitem')
    .map((item) =>
      /(Atelier|Comète|Banque|Maison|Studio|Coopérative|Groupe)/.exec(item.textContent),
    )
    .map((found) => found?.[1]);
const kinds = async () =>
  (await api.get<{ items: Priority[] }>('/priorities')).items.map(({ kind }) => kind);

beforeEach(async () => {
  await loginAsDemo();
});

describe('searching', () => {
  it('starts from the profile and answers in a sentence', async () => {
    const { user } = open();
    expect(await screen.findByRole('heading', { name: 'Que cherchez-vous ?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Poste')).toHaveValue('Développeur backend');
    expect(screen.getByLabelText('Lieu')).toHaveValue('Lyon');

    await user.click(screen.getByRole('button', { name: 'Chercher' }));
    expect(
      await screen.findByText("5 offres répondent à votre recherche, 1 s'en approche."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Que cherchez-vous ?' })).not.toBeInTheDocument();
    const close = within(screen.getByRole('list', { name: 'Offres proches' }));
    expect(close.getByRole('button', { name: 'Développeur polyvalent (H/F)' })).toBeInTheDocument();
    // La même recherche, ailleurs.
    expect(screen.getByRole('link', { name: /^Indeed/ })).toHaveAttribute(
      'href',
      'https://fr.indeed.com/jobs?q=D%C3%A9veloppeur+backend&l=Lyon',
    );
  });

  it('says which field to correct', async () => {
    const { user } = open();
    await user.clear(await screen.findByLabelText('Poste'));
    await user.click(screen.getByRole('button', { name: 'Chercher' }));
    expect(await screen.findByText('Ce champ est obligatoire.')).toBeInTheDocument();
    expect(screen.getByLabelText('Poste')).toBeInvalid();
  });

  it('helps when nothing is found', async () => {
    const nothing = { ...criteria, contract_type: 'freelance' };
    await api.put('/job-search', nothing);
    open();
    expect(await screen.findByText('Aucune offre pour cette recherche.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^LinkedIn/ })).toBeInTheDocument();
  });

  it('keeps the last offers when the service is down', async () => {
    await api.put('/job-search', criteria);
    const error = {
      code: 'JOB_SEARCH_UNAVAILABLE',
      message: "Le service d'offres ne répond pas pour le moment.",
      details: null,
    };
    server.use(
      http.post('/api/job-search/refresh', () => HttpResponse.json({ error }, { status: 503 })),
    );
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ne répond pas');
    expect(await answer()).toBeInTheDocument();
  });
});

describe('reading an offer', () => {
  beforeEach(() => api.put('/job-search', criteria));

  it('highlights the skills of the person, and lays the advert out', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Développeur backend (H/F)' }));
    const panel = within(screen.getByRole('dialog', { name: 'Développeur backend (H/F)' }));
    expect(await panel.findByRole('heading', { name: 'Vos missions' })).toBeInTheDocument();
    // Une fois dans la légende, une fois dans l'annonce.
    for (const skill of ['Rust', 'PostgreSQL', 'Docker']) {
      const marks = panel.getAllByText(skill);
      expect(marks.map((mark) => mark.tagName)).toEqual(['MARK', 'MARK']);
    }
    expect(
      panel.getByRole('link', { name: "Voir l'annonce sur LinkedIn (nouvel onglet)" }),
    ).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('follows an offer in one click', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Développeur backend (H/F)' }));
    const panel = within(screen.getByRole('dialog'));
    await user.click(panel.getByRole('button', { name: 'Suivre cette offre' }));

    const link = await panel.findByRole('link', { name: 'Voir ma candidature' });
    const { items } = await api.get<Paginated<Application>>('/applications');
    const created = items.find((item) => item.company === 'Atelier Nova')!;
    expect(link).toHaveAttribute('href', `/app/applications/${created.id}`);
    expect(created).toMatchObject({ status: 'wishlist', source: 'linkedin', analysis_todo: true });
    expect(created.offer_text).toContain("À l'aise avec Rust");

    await user.click(screen.getByRole('button', { name: 'Fermer le panneau' }));
    expect(screen.getByText('Suivie')).toBeInTheDocument();
  });

  it('puts an offer aside, and takes it back', async () => {
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Développeur backend (H/F)' }));
    await user.click(screen.getByRole('button', { name: 'Écarter' }));

    expect(await screen.findByText('Offre écartée.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Annuler/ })).toHaveFocus());
    expect(screen.getByText(/^4 offres répondent/)).toBeInTheDocument();
    expect((await api.get<JobSearch>('/job-search')).total).toBe(5);

    await user.click(screen.getByRole('button', { name: /^Annuler/ }));
    expect(await screen.findByText(/^5 offres répondent/)).toBeInTheDocument();
  });

  it('puts first the offers that look like the person', async () => {
    const { user } = open();
    await answer();
    expect(companies()).toEqual(['Atelier', 'Banque', 'Maison', 'Studio', 'Coopérative', 'Groupe']);
    await user.click(screen.getByRole('radio', { name: 'Selon mon profil' }));
    expect(companies().slice(0, 2)).toEqual(['Atelier', 'Maison']);
  });
});

describe('new offers', () => {
  it('stay marked while the page is open, and no longer wait on the dashboard', async () => {
    await api.put('/job-search', criteria);
    await api.post('/job-search/refresh');
    expect(await kinds()).toContain('offers');

    const { queryClient } = open();
    expect(await screen.findByText('Nouvelle')).toBeInTheDocument();
    expect(screen.getByText(/^1 nouvelle\. Recherche faite/)).toBeInTheDocument();
    await waitFor(async () => expect(await kinds()).not.toContain('offers'));

    // Une relecture de la liste ne les fait pas oublier.
    await queryClient.refetchQueries({ queryKey: ['job-search'] });
    expect(db().jobSearches![db().users[0]!.id]!.offers.some((o) => o.is_new)).toBe(false);
    expect(screen.getByText('Nouvelle')).toBeInTheDocument();
  });
});

describe('an account without access', () => {
  it('is told why, where to look, and how to follow an advert anyway', async () => {
    await api.post('/auth/register', {
      email: 'sam@example.com',
      password: 'un-mot-de-passe',
      display_name: 'Sam',
    });
    open();
    expect(
      await screen.findByRole('heading', { name: /n'est pas ouverte à votre compte/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Découvrir freehire/ })).toHaveAttribute(
      'href',
      'https://freehire.me',
    );
    expect(screen.getByRole('link', { name: /^Installer mon Hublot/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Coller une annonce' })).toHaveAttribute(
      'href',
      '/app/applications?new=1',
    );
    expect(screen.queryByRole('button', { name: 'Chercher' })).not.toBeInTheDocument();
  });
});
