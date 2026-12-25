/**
 * Page des candidatures : filtres dans l'adresse, panneau qui s'adapte aux
 * données, filtres enregistrés, liste chargée par pages et comparaison.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { Application } from '../../api/types';
import { db, uuid } from '../../mocks/db';
import { server } from '../../mocks/node';
import { nowIso } from '../../mocks/time';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ApplicationsPage } from './ApplicationsPage';

beforeEach(async () => {
  await loginAsDemo();
});
afterEach(() => vi.unstubAllGlobals());

/** Affiche l'adresse courante, pour vérifier ce qu'une page rechargée retrouverait. */
function Address() {
  const { search } = useLocation();
  return <output data-testid="address">{search}</output>;
}

function openPage(search = '') {
  return renderWithProviders(
    <>
      <ApplicationsPage />
      <Address />
    </>,
    { route: `/app/applications${search}` },
  );
}

const address = () => screen.getByTestId('address').textContent;
const companies = () =>
  within(screen.getByRole('table'))
    .getAllByRole('link')
    .map((link) => link.textContent);

/** Ajoute des candidatures au compte de démonstration. */
function addApplications(count: number, fields: (i: number) => Partial<Application>) {
  const owner = db().users[0]!.id;
  for (let i = 0; i < count; i += 1)
    db().applications.push({
      id: uuid(),
      user_id: owner,
      company: `Entreprise ${String(i).padStart(3, '0')}`,
      job_title: 'Poste',
      contract_type: null,
      source: null,
      offer_url: null,
      offer_text: null,
      location: null,
      remote_policy: null,
      salary: null,
      status: 'wishlist',
      applied_at: null,
      follow_up_at: null,
      notes: null,
      match_analysis: null,
      analysis_todo: false,
      created_at: nowIso(),
      updated_at: nowIso(),
      ...fields(i),
    });
}

describe('ApplicationsPage: filters', () => {
  it('opens an address shared before, and removes its filters one by one', async () => {
    const { user } = openPage('?view=list&contract=cdi&status=applied');

    expect(await screen.findByText('2 candidatures')).toBeInTheDocument();
    expect(companies()).toEqual(['Phare Énergie', 'Brume Studio']);

    await user.click(screen.getByRole('button', { name: 'Retirer le filtre Envoyée' }));
    expect(await screen.findByText('5 candidatures')).toBeInTheDocument();
    expect(address()).toBe('?contract_type=cdi&view=list');

    await user.click(screen.getByRole('button', { name: 'Tout effacer' }));
    await waitFor(() => expect(companies()).toHaveLength(6));
    expect(address()).toBe('?view=list');
    expect(screen.queryByText(/^\d+ candidatures?$/)).not.toBeInTheDocument();
  });

  it('only offers the criteria that tell applications apart', async () => {
    const { user } = openPage();
    await user.click(await screen.findByRole('button', { name: 'Filtres' }));

    const contracts = await screen.findByRole('group', { name: 'Contrat' });
    expect(
      within(contracts)
        .getAllByRole('checkbox')
        .map((choice) => choice.closest('label')?.textContent),
    ).toEqual(['CDI 5', 'Alternance 1']);
    // Aucune annonce analysée : ni compétence ni compatibilité à filtrer.
    expect(screen.queryByRole('group', { name: 'Compétences demandées' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Compatibilité minimale' })).toBeNull();

    await user.click(within(contracts).getByRole('checkbox', { name: 'Alternance 1' }));
    expect(await screen.findByText('1 candidature')).toBeInTheDocument();
    expect(address()).toBe('?contract_type=apprenticeship');
    // Les autres critères disent ce qu'ils montreraient avec ce filtre.
    const statuses = screen.getByRole('group', { name: 'Statut' });
    await waitFor(() =>
      expect(within(statuses).getByRole('checkbox', { name: 'Envoyée 0' })).toBeDisabled(),
    );
    expect(within(statuses).getByRole('checkbox', { name: 'À postuler 1' })).toBeEnabled();
  });

  it('filters by asked skill and by score once offers are analysed', async () => {
    const offer = db().applications.find((a) => a.offer_text);
    await api.post(`/applications/${offer?.id ?? ''}/analyze`);
    const { user } = openPage('?view=list');
    await user.click(await screen.findByRole('button', { name: 'Filtres' }));

    const skills = await screen.findByRole('group', { name: 'Compétences demandées' });
    await user.click(within(skills).getByRole('checkbox', { name: 'Kubernetes 1' }));
    await waitFor(() => expect(companies()).toEqual(['Océane Logistique']));
    // L'étiquette porte le nom de la compétence, pas sa clé.
    expect(
      await screen.findByRole('button', { name: 'Retirer le filtre Kubernetes' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '40 et plus' }));
    expect(address()).toBe('?skill=kubernetes&min_score=40&view=list');
  });

  it('searches the offers without accents once the typing stops', async () => {
    const { user } = openPage('?view=list');
    const search = await screen.findByRole('searchbox', { name: 'Rechercher une candidature' });

    await user.type(search, 'oceane flotte');
    await waitFor(() => expect(address()).toBe('?q=oceane+flotte&view=list'));
    await waitFor(() => expect(companies()).toEqual(['Océane Logistique']));

    // Un espace en fin de mot reste là pendant la frappe du suivant.
    await user.type(search, ' ');
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(search).toHaveValue('oceane flotte ');

    await user.clear(search);
    await user.type(search, 'introuvable');
    expect(
      await screen.findByText('Aucune candidature ne correspond à ces filtres.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tout effacer' }));
    expect(search).toHaveValue('');
    await waitFor(() => expect(companies()).toHaveLength(6));
  });

  it('keeps the filtered-out columns of the board in place', async () => {
    openPage('?status=applied');
    const column = async (name: string) =>
      within((await screen.findByRole('heading', { name })).closest('section') as HTMLElement);

    expect((await column('Envoyées 2')).getAllByRole('listitem')).toHaveLength(2);
    expect((await column('À postuler –')).getByText('Hors de vos filtres')).toBeInTheDocument();
  });

  it('moves the focus to the next label when one is removed', async () => {
    const { user } = openPage('?contract_type=cdi&status=applied&source=linkedin');
    const first = await screen.findByRole('button', { name: 'Retirer le filtre Envoyée' });
    first.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Retirer le filtre CDI' })).toHaveFocus();
  });
});

describe('ApplicationsPage: saved filters', () => {
  it('saves the filters, applies them again, renames then deletes them', async () => {
    const { user } = openPage('?contract_type=cdi&status=applied');
    await user.click(await screen.findByRole('button', { name: 'Enregistrer ces filtres' }));

    const form = screen.getByRole('form', { name: 'Enregistrer ces filtres' });
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }));
    expect(within(form).getByText('Donnez un nom à ce filtre.')).toBeInTheDocument();
    await user.type(within(form).getByLabelText('Nom du filtre'), 'CDI envoyés{Enter}');

    const saved = await screen.findByRole('button', { name: 'CDI envoyés' });
    expect(saved).toHaveAttribute('aria-pressed', 'true');
    expect(db().savedFilters?.[0]?.query).toBe('status=applied&contract_type=cdi');

    // Un second clic l'enlève, un troisième le remet.
    await user.click(saved);
    expect(address()).toBe('');
    expect(saved).toHaveAttribute('aria-pressed', 'false');
    await user.click(saved);
    expect(address()).toBe('?status=applied&contract_type=cdi');

    await user.click(screen.getByRole('button', { name: 'Renommer le filtre' }));
    const name = screen.getByLabelText('Nom du filtre');
    await user.clear(name);
    await user.type(name, 'Envoyés{Enter}');
    expect(await screen.findByRole('button', { name: 'Envoyés' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Supprimer le filtre' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Envoyés' })).toBeNull());
    // Les critères restent : on peut les enregistrer de nouveau.
    expect(address()).toBe('?status=applied&contract_type=cdi');
  });

  it('offers to replace a filter that has the same name', async () => {
    await api.post('/saved-filters', { name: 'Ma vue', query: 'status=offer' });
    const { user } = openPage('?contract_type=cdi');
    await user.click(await screen.findByRole('button', { name: 'Enregistrer ces filtres' }));
    await user.type(screen.getByLabelText('Nom du filtre'), 'ma vue{Enter}');

    expect(await screen.findByText('Un de vos filtres porte déjà ce nom.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Le remplacer' }));
    await waitFor(() => expect(db().savedFilters?.[0]?.query).toBe('contract_type=cdi'));
    expect(db().savedFilters).toHaveLength(1);
  });
});

describe('ApplicationsPage: many applications', () => {
  it('loads the list page by page', async () => {
    addApplications(60, () => ({}));
    const { user } = openPage('?view=list');

    expect(await screen.findByText('50 sur 66')).toBeInTheDocument();
    expect(companies()).toHaveLength(50);
    await user.click(screen.getByRole('button', { name: 'Afficher la suite' }));
    await waitFor(() => expect(companies()).toHaveLength(66));
    expect(screen.queryByRole('button', { name: 'Afficher la suite' })).toBeNull();
  });

  it('loads the rest when the end comes near, even if signals arrive together', async () => {
    let signal: (...visible: boolean[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          signal = (...visible) => callback(visible.map((isIntersecting) => ({ isIntersecting })));
        }
        observe() {}
        disconnect() {}
      },
    );
    addApplications(60, () => ({}));
    openPage('?view=list');
    await screen.findByText('50 sur 66');

    act(() => signal(false));
    expect(companies()).toHaveLength(50);
    act(() => signal(false, true));
    await waitFor(() => expect(companies()).toHaveLength(66));
  });

  it('says so, and offers to try again, when the rest does not load', async () => {
    addApplications(60, () => ({}));
    const { user } = openPage('?view=list');
    await screen.findByText('50 sur 66');
    server.use(http.get('/api/applications', () => HttpResponse.json({}, { status: 500 })));

    await user.click(screen.getByRole('button', { name: 'Afficher la suite' }));
    expect(await screen.findByText("La suite n'a pas pu se charger.")).toBeInTheDocument();
    expect(companies()).toHaveLength(50);
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(companies()).toHaveLength(66));
  });

  it('tells when the board does not show everything, with the real counts', async () => {
    addApplications(250, (i) => ({ status: i < 230 ? 'applied' : 'rejected' }));
    openPage();
    expect(
      await screen.findByText(
        '200 candidatures sur 256 sont affichées. Filtrez pour voir les autres.',
      ),
    ).toBeInTheDocument();
    // 230 ajoutées et 2 du compte de démonstration.
    expect(await screen.findByRole('heading', { name: 'Envoyées 232' })).toBeInTheDocument();
  });

  it('compares two ticked applications, even across two searches', async () => {
    const { user } = openPage('?view=list');
    const tick = async (company: string) =>
      user.click(await screen.findByRole('checkbox', { name: `Comparer ${company}` }));
    const id = (company: string) => db().applications.find((a) => a.company === company)?.id;

    await tick('Cartographe');
    expect(screen.getByText(/cochez une deuxième candidature/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Comparer' })).toBeNull();

    await user.type(screen.getByRole('searchbox'), 'boreal');
    await waitFor(() => expect(companies()).toEqual(['Atelier Boréal']));
    await tick('Atelier Boréal');
    expect(screen.getByRole('link', { name: 'Comparer' })).toHaveAttribute(
      'href',
      `/app/applications/compare?first=${id('Cartographe')}&second=${id('Atelier Boréal')}`,
    );

    await user.clear(screen.getByRole('searchbox'));
    await waitFor(() => expect(companies()).toHaveLength(6));
    expect(screen.getByRole('checkbox', { name: 'Comparer Marée Haute' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByRole('checkbox', { name: 'Comparer Marée Haute' })).toBeEnabled();
  });
});

describe('ApplicationsPage: board', () => {
  it('moves a card at once, and puts it back if the API refuses', async () => {
    let refuse: () => void = () => {};
    const { user } = openPage();
    const card = await screen.findByRole('combobox', {
      name: 'Statut de la candidature Cartographe',
    });
    const column = (name: RegExp) =>
      within(screen.getByRole('heading', { name }).closest('section') as HTMLElement);

    server.use(
      http.patch('/api/applications/:id', async () => {
        await new Promise<void>((resolve) => (refuse = resolve));
        return HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Panne.', details: null } },
          { status: 500 },
        );
      }),
    );
    await user.selectOptions(card, 'applied');
    // Avant même la réponse, la carte a changé de colonne, avec ses dates.
    await waitFor(() =>
      expect(column(/^Envoyées/).getByRole('link', { name: 'Cartographe' })).toBeInTheDocument(),
    );
    expect(column(/^Envoyées/).getByText('Relance la semaine prochaine')).toBeInTheDocument();
    act(() => refuse());
    await waitFor(() =>
      expect(column(/^À postuler/).getByRole('link', { name: 'Cartographe' })).toBeInTheDocument(),
    );
  });
});

describe('ApplicationsPage: the review', () => {
  it('opens next to the board and the list, and keeps the filters for later', async () => {
    const { user } = openPage('?view=list&status=applied');
    await waitFor(() => expect(companies()).toHaveLength(2));

    await user.click(screen.getByRole('radio', { name: 'Bilan' }));
    expect(address()).toBe('?status=applied&view=review');
    // Le bilan porte sur toute la recherche : ni filtre ni recherche.
    expect(await screen.findByText('4', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filtres/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Liste' }));
    expect(address()).toBe('?status=applied&view=list');
    await waitFor(() => expect(companies()).toHaveLength(2));
  });
});
