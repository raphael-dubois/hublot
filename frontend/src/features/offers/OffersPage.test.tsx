/**
 * Page Offres : la recherche partie du profil, plusieurs recherches et leurs sites, la
 * lecture surlignée, ce que l'on fait d'une offre, les nouvelles, une panne du service
 * et un compte sans accès. Sans `matchMedia`, l'annonce s'ouvre dans un panneau, comme
 * au téléphone.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type {
  Application,
  JobSearchDetail,
  JobSearchesOverview,
  Paginated,
  Priority,
} from '../../api/types';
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
const save = (search: object = criteria) => api.post<JobSearchDetail>('/job-searches', search);
const saved = async () => (await api.get<JobSearchesOverview>('/job-searches')).items;
/** Fait croire que les recherches datent de plusieurs heures. */
const age = (hours: number) => {
  for (const search of db().savedSearches ?? [])
    search.searched_at = new Date(Date.now() - hours * 3_600_000).toISOString();
};
const outage = () =>
  HttpResponse.json(
    {
      error: {
        code: 'JOB_SEARCH_UNAVAILABLE',
        message: "Le service d'offres ne répond pas pour le moment.",
        details: null,
      },
    },
    { status: 503 },
  );
const answer = () => screen.findByText(/répondent à votre recherche/);
/** Entreprises de la liste, de haut en bas. */
const companies = () =>
  screen
    .getAllByRole('list', { name: /^Offres (exactes|proches)$/ })
    .flatMap((list) => within(list).getAllByRole('listitem'))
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
    // Un lecteur d'écran passe d'un groupe à l'autre par leurs titres.
    for (const name of ['Offres exactes', 'Offres proches'])
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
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

  it('asks for more than a letter, except for C and R', async () => {
    const { user } = open();
    const job = await screen.findByLabelText('Poste');
    await user.clear(job);
    await user.type(job, 'n{Enter}');
    expect(await screen.findByText(/^Une seule lettre ne dit pas/)).toBeInTheDocument();
    expect(await saved()).toEqual([]);
    await user.clear(job);
    await user.type(job, 'C{Enter}');
    await waitFor(async () => expect(await saved()).toHaveLength(1));
  });

  it('says that a saved search has not been answered yet, and tries again', async () => {
    await save();
    const [stored] = db().savedSearches!;
    Object.assign(stored!, { alerts: false, searched_at: null, found: [] });
    server.use(http.post('/api/job-searches/:id/refresh', outage));
    const { user } = open();
    expect(
      await screen.findByText("Le service d'offres n'a pas encore répondu."),
    ).toBeInTheDocument();
    expect(screen.queryByText('Aucune offre pour cette recherche.')).not.toBeInTheDocument();
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await answer()).toBeInTheDocument();
  });

  it('helps when nothing is found', async () => {
    await save({ ...criteria, contract_type: 'freelance' });
    open();
    expect(await screen.findByText('Aucune offre pour cette recherche.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^LinkedIn/ })).toBeInTheDocument();
  });

  it('keeps the last offers when the service is down', async () => {
    await save();
    server.use(http.post('/api/job-searches/:id/refresh', outage));
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ne répond pas');
    expect(await answer()).toBeInTheDocument();
  });
});

describe('reading an offer', () => {
  beforeEach(() => save());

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
    const [search] = await saved();
    const kept = () => api.get<JobSearchDetail>(`/job-searches/${search!.id}`);
    expect((await kept()).offers).toHaveLength(5);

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
    const { id } = await save({ ...criteria, alerts: false });
    age(13);
    await api.post(`/job-searches/${id}/refresh`);
    expect(await kinds()).toContain('offers');

    const { queryClient } = open();
    expect(await screen.findByText('Nouvelle')).toBeInTheDocument();
    expect(screen.getByText(/^1 nouvelle\. Recherche faite/)).toBeInTheDocument();
    await waitFor(async () => expect(await kinds()).not.toContain('offers'));

    // Une relecture de la liste ne les fait pas oublier.
    await queryClient.refetchQueries({ queryKey: ['job-searches'] });
    expect(db().jobOffers!.every((offer) => offer.seen)).toBe(true);
    expect(screen.getByText('Nouvelle')).toBeInTheDocument();
  });

  it('are looked for when an old search is opened', async () => {
    await save({ ...criteria, alerts: false });
    age(13);
    open();
    expect(await screen.findByText('Nouvelle')).toBeInTheDocument();
    expect(screen.getByText(/Recherche faite à l'instant/)).toBeInTheDocument();
  });
});

describe('several searches', () => {
  const register = () => within(screen.getByRole('navigation', { name: 'Mes recherches' }));
  const current = () => register().getByRole('link', { current: 'page' });
  const accountant = { ...criteria, query: 'Comptable', contract_type: 'cdi' };

  it('are one click away, with what is new in each', async () => {
    await save();
    const second = await save({ ...accountant, town_code: '69123', radius_km: 20 });
    age(13);
    // Le serveur a cherché pendant ce temps : la seconde a déjà été vue.
    await saved();
    await api.post(`/job-searches/${second.id}/seen`);

    // Sans adresse précise, celle qui a du nouveau s'ouvre, et le reste une fois lue.
    const { user } = open();
    expect(await screen.findByText(/^6 offres répondent/)).toBeInTheDocument();
    await waitFor(() => expect(current()).toHaveAccessibleName('Développeur backend, Lyon, 30 km'));

    await user.click(register().getByRole('link', { name: /^Comptable/ }));
    expect(await screen.findByText(/^3 offres répondent/)).toBeInTheDocument();
    expect(current()).toHaveAccessibleName('Comptable, CDI, Lyon, 20 km');
  });

  it('are added without a name, from the place and the contract of the last one', async () => {
    await save(accountant);
    const { user } = open();
    await user.click(await screen.findByRole('link', { name: 'Ajouter une recherche' }));
    expect(screen.getByRole('heading', { name: 'Que cherchez-vous ?' })).toBeInTheDocument();
    expect(screen.queryByText(/répondent/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Poste')).toHaveValue('');
    expect(screen.getByLabelText('Poste')).toHaveFocus();
    expect(screen.getByLabelText('Lieu')).toHaveValue('Lyon');
    expect(screen.getByLabelText('Contrat')).toHaveValue('cdi');

    await user.keyboard('Acheteur{Enter}');
    expect(await answer()).toBeInTheDocument();
    expect(current()).toHaveAccessibleName('Acheteur, CDI, Lyon, 30 km');
    expect((await saved()).map(({ name, alerts }) => [name, alerts])).toEqual([
      ['Comptable', true],
      ['Acheteur', true],
    ]);
    // Le focus ne se perd pas avec le formulaire.
    expect(screen.getByRole('button', { name: 'Modifier « Acheteur »' })).toHaveFocus();
  });

  it('stop at ten', async () => {
    for (let i = 1; i <= 10; i += 1) await save({ ...criteria, query: `Métier ${i}` });
    open();
    expect(await screen.findByText('Dix recherches au plus.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ajouter une recherche' })).not.toBeInTheDocument();
  });

  it('change their name without searching, and their criteria with it', async () => {
    await save(accountant);
    age(1);
    const [before] = await saved();
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Modifier « Comptable »' }));
    await user.type(screen.getByLabelText(/^Nom/), 'Mon cap');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(current()).toHaveAccessibleName('Mon cap, Comptable, CDI, Lyon, 30 km'),
    );
    expect((await saved())[0]!.searched_at).toBe(before!.searched_at);

    await user.click(screen.getByRole('button', { name: 'Modifier « Mon cap »' }));
    await user.selectOptions(screen.getByLabelText('Contrat'), 'Tous');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(current()).toHaveAccessibleName('Mon cap, Comptable, Lyon, 30 km'));
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect((await saved())[0]!.searched_at).not.toBe(before!.searched_at);
  });

  it('keep the form open when the service does not answer', async () => {
    await save(accountant);
    server.use(http.patch('/api/job-searches/:id', outage));
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Modifier « Comptable »' }));
    await user.type(screen.getByLabelText('Poste'), ' général');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ne répond pas');
    expect(screen.getByLabelText('Poste')).toHaveValue('Comptable général');
    expect(screen.getByText(/^3 offres répondent/)).toBeInTheDocument();
  });

  it('are deleted once confirmed, and the next one opens', async () => {
    await save(accountant);
    await save({ ...criteria, query: 'Acheteur' });
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Modifier « Comptable »' }));
    await user.click(screen.getByRole('button', { name: 'Supprimer' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Supprimer « Comptable » ?' }));
    await user.click(dialog.getByRole('button', { name: 'Supprimer la recherche' }));
    await waitFor(() => expect(current()).toHaveAccessibleName('Acheteur, Lyon, 30 km'));
    expect(await saved()).toHaveLength(1);
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
  });

  it('have an alert that a switch turns off', async () => {
    await save(accountant);
    const { user } = open();
    const alert = await screen.findByRole('switch', { name: "M'alerter des nouvelles offres" });
    expect(alert).toBeChecked();
    await user.click(alert);
    expect(alert).not.toBeChecked();
    await waitFor(async () => expect((await saved())[0]!.alerts).toBe(false));
  });
});

describe('the sites', () => {
  const button = (name: string) => screen.getByRole('button', { name });
  const site = (name: string | RegExp) => screen.getByRole('checkbox', { name });
  beforeEach(() => save());

  it('filter the list at once, then the search', async () => {
    const { user } = open();
    await answer();
    await user.click(button('Tous les sites'));
    expect(site('LinkedIn 2')).not.toBeChecked();
    expect(site('EURES')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /La bonne alternance/ })).toBeNull();

    await user.click(site('LinkedIn 2'));
    expect(button('LinkedIn')).toBeInTheDocument();
    expect(companies()).toEqual(['Atelier', 'Groupe']);
    await user.click(site('Cadremploi 1'));
    expect(button('2 sites')).toBeInTheDocument();
    expect(companies()).toEqual(['Atelier', 'Coopérative', 'Groupe']);
    // Une seule demande, une fois le choix fait.
    expect((await saved())[0]!.criteria.sites).toEqual([]);
    const text = "2 offres répondent à votre recherche, 1 s'en approche.";
    expect(await screen.findByText(text, {}, { timeout: 4000 })).toBeInTheDocument();
    expect((await saved())[0]!.criteria.sites).toEqual(['linkedin', 'cadremploi']);
  });

  it('are kept when the person leaves before the search starts', async () => {
    const { user, unmount } = open();
    await answer();
    await user.click(button('Tous les sites'));
    await user.click(site(/^HelloWork/));
    unmount();
    await waitFor(async () => expect((await saved())[0]!.criteria.sites).toEqual(['hellowork']));
  });

  it('still filter the offers kept when the service does not answer', async () => {
    server.use(http.patch('/api/job-searches/:id', outage));
    const { user } = open();
    await answer();
    await user.click(button('Tous les sites'));
    await user.click(site(/^HelloWork/));
    const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
    expect(alert).toHaveTextContent('ne répond pas');
    expect(screen.getByText('Une offre répond à votre recherche.')).toBeInTheDocument();
    server.resetHandlers();
    // « Actualiser » cherche ce que la personne a choisi.
    await user.click(button('Actualiser'));
    await waitFor(async () => expect((await saved())[0]!.criteria.sites).toEqual(['hellowork']));
  });

  it('never leave the person without a way out', async () => {
    const [search] = await saved();
    await api.patch(`/job-searches/${search!.id}`, { sites: ['eures'] });
    const { user } = open();
    expect(await screen.findByText('Aucune offre pour cette recherche.')).toBeInTheDocument();
    await user.click(button('Chercher sur tous les sites'));
    expect(await answer()).toBeInTheDocument();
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

describe('offers kept by an agent', () => {
  const kept = () => screen.findByRole('region', { name: 'Gardées par Claude' });

  it('stay when the search changes, without counting as an answer', async () => {
    const { id } = await save();
    await api.post('/agents/requests/accept', { request: 'demo-claude', can_write: true });
    await api.patch(`/job-searches/${id}`, { query: 'Comptable' });
    const { unmount } = open();
    expect(within(await kept()).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('5 offres répondent à votre recherche.')).toBeInTheDocument();
    unmount();

    await api.patch(`/job-searches/${id}`, { contract_type: 'freelance' });
    open();
    expect(within(await kept()).getAllByRole('listitem')).toHaveLength(2);
    expect(
      screen.getByText(/^Aucune offre ne répond à votre recherche\. Les offres gardées/),
    ).toBeInTheDocument();
  });

  it('come first, with the reason, and the others stay', async () => {
    await save();
    await api.post('/agents/requests/accept', { request: 'demo-claude', can_write: true });
    const { user } = open();
    const block = within(await kept());
    expect(block.getAllByRole('listitem')).toHaveLength(2);
    expect(block.getByText(/^«.L'annonce la plus récente/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Les autres offres' }),
    ).toBeInTheDocument();
    expect(companies()).toHaveLength(4);

    const [first] = block.getAllByRole('button', { name: /^Développeur/ });
    await user.click(first!);
    const panel = within(await screen.findByRole('dialog'));
    expect(panel.getByRole('region', { name: 'Les mots de vos agents' })).toHaveTextContent(
      /Claude, aujourd'hui à/,
    );
    await user.click(panel.getByRole('button', { name: 'Écarter' }));
    // Elle garde sa place, le temps de se raviser.
    expect(await block.findByText('Offre écartée.')).toBeInTheDocument();
  });

  it('do not change the page of someone without an agent', async () => {
    await save();
    open();
    await answer();
    expect(screen.queryByRole('region', { name: /^Gardées/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Les autres offres' })).toBeNull();
  });

  it('do not prevent the page from opening when they cannot be read', async () => {
    await save();
    server.use(http.get('/api/agents/words', outage));
    open();
    expect(await answer()).toBeInTheDocument();
  });
});
