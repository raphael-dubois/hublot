/**
 * Certifications : les conseils arrivent seuls, une seule fois par visite ; la
 * personne décide, et ajoute celles qu'elle a déjà.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, ApiError } from '../../api/client';
import type { CertificationsOverview, UserCertification } from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { CertificationsSection } from './CertificationsSection';

const CKA = 'Certified Kubernetes Administrator (CKA)';
const TOEIC = 'Certification TOEIC 4 compétences (écouter, parler, lire et écrire)';

/** « Écarter : CKA » : jsdom retire l'espace qui précède les deux-points. */
const named = (label: string, title: string) => ({ name: `${label}: ${title}` });

const overview = () => api.get<CertificationsOverview>('/certifications');
const recommend = () => api.post<CertificationsOverview>('/certifications/recommend');
const idsOf = ({ items }: CertificationsOverview, status: UserCertification['status']) =>
  items.filter((item) => item.status === status).map((item) => item.certification.id);

/** L'annonce de la démonstration demande Kubernetes et l'anglais. */
async function readOffers() {
  for (const { id } of db().applications.filter((offer) => offer.offer_text))
    await api.post(`/applications/${id}/analyze`);
}

const setAutomatic = (enabled: boolean) => api.patch('/ai/settings', { auto_analysis: enabled });

beforeEach(async () => {
  await loginAsDemo();
});

describe('CertificationsSection', () => {
  it('advises real certifications by itself, with a reason and the official page', async () => {
    await readOffers();
    renderWithProviders(<CertificationsSection />);

    const title = await screen.findByRole('heading', { name: CKA });
    const advice = within(title.closest('li') as HTMLElement);
    expect(
      advice.getByText(/Elle prouve «.Kubernetes.», une compétence demandée par/),
    ).toBeInTheDocument();
    expect(advice.getByRole('link', { name: /^Page officielle/ })).toHaveAttribute(
      'href',
      'https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/',
    );
    expect(screen.getByRole('heading', { name: TOEIC })).toBeInTheDocument();
  });

  it('waits until the offers are read, since they say what to prove', async () => {
    renderWithProviders(<CertificationsSection />);
    expect(await screen.findByRole('button', { name: 'Me conseiller' })).toBeInTheDocument();
    expect((await overview()).outdated).toBe(true);
  });

  it('leaves the choice to the person when the automatic AI is off', async () => {
    await readOffers();
    await setAutomatic(false);
    const { user } = renderWithProviders(<CertificationsSection />);

    await user.click(await screen.findByRole('button', { name: 'Me conseiller' }));
    expect(await screen.findByRole('heading', { name: CKA })).toBeInTheDocument();

    // Une compétence de plus : l'écran le dit, et rien ne part tout seul.
    await api.post('/skills', { name: 'Terraform' });
    renderWithProviders(<CertificationsSection />);
    expect(await screen.findByText('Ces conseils ne sont plus à jour.')).toBeInTheDocument();
  });

  it('tries once per visit, then offers to retry', async () => {
    await readOffers();
    let calls = 0;
    server.use(
      http.post('/api/certifications/recommend', () => {
        calls += 1;
        return HttpResponse.json(
          { error: { code: 'AI_PROVIDER_ERROR', message: 'Gemini ne répond pas.', details: null } },
          { status: 503 },
        );
      }),
    );
    const { user, queryClient } = renderWithProviders(<CertificationsSection />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini ne répond pas.');
    await queryClient.invalidateQueries();
    expect(calls).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(calls).toBe(2));
  });

  it('asks for a target job when nothing is known about the person', async () => {
    const s = db();
    s.applications = [];
    s.stories = [];
    for (const profile of Object.values(s.profiles))
      Object.assign(profile, { target_role: null, skills: [] });
    renderWithProviders(<CertificationsSection />);

    expect(
      await screen.findByText(/Hublot AI ne connaît pas encore votre cap/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'votre profil' })).toHaveAttribute(
      'href',
      '/app/settings?section=profile',
    );
  });

  it('follows a certification from planned to passed, then lets it go', async () => {
    await readOffers();
    const { user } = renderWithProviders(<CertificationsSection />);

    await user.click(await screen.findByRole('button', named('Je la prévois', CKA)));
    const mine = within(await screen.findByRole('region', { name: 'Vos certifications' }));
    expect(await mine.findByRole('heading', { name: 'Prévues' })).toBeInTheDocument();
    // Le bouton a disparu avec le conseil : le clavier repart de la liste.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Conseillées' })).toHaveFocus());

    await user.click(mine.getByRole('button', named("Je l'ai obtenue", CKA)));
    expect(await mine.findByRole('heading', { name: 'Obtenues' })).toBeInTheDocument();
    expect(mine.queryByRole('heading', { name: 'Prévues' })).not.toBeInTheDocument();

    await user.click(mine.getByRole('button', named('Retirer', CKA)));
    expect(await mine.findByText(/Vous en avez déjà/)).toBeInTheDocument();
  });

  it('never advises again what the person set aside, until she changes her mind', async () => {
    await readOffers();
    const { user } = renderWithProviders(<CertificationsSection />);

    await user.click(await screen.findByRole('button', named('Écarter', TOEIC)));
    await user.click(await screen.findByText('Une certification écartée'));
    expect(idsOf(await recommend(), 'suggested')).not.toContain('RS7229');

    await user.click(screen.getByRole('button', named('Ne plus écarter', TOEIC)));
    await waitFor(async () => expect(idsOf(await overview(), 'dismissed')).toEqual([]));
    expect(idsOf(await recommend(), 'suggested')).toContain('RS7229');
  });

  it('finds a certification the person already has, from two letters', async () => {
    const { user } = renderWithProviders(<CertificationsSection />);
    await user.click(await screen.findByRole('button', { name: 'Ajouter une certification' }));
    const panel = within(await screen.findByRole('dialog', { name: 'Ajouter une certification' }));

    await user.type(panel.getByLabelText('Rechercher'), 'pi');
    await user.click(await panel.findByRole('button', named("Je l'ai", 'Certificat Pix')));
    const chosen = await panel.findByRole('button', {
      ...named("Je l'ai", 'Certificat Pix'),
      pressed: true,
    });
    expect(idsOf(await overview(), 'passed')).toEqual(['RS6894']);
    // Un clic de trop se rattrape au même endroit.
    await user.click(chosen);
    await waitFor(async () => expect(idsOf(await overview(), 'passed')).toEqual([]));

    // Sortie du registre : on peut l'avoir, plus la préparer.
    await user.clear(panel.getByLabelText('Rechercher'));
    await user.type(panel.getByLabelText('Rechercher'), 'test toeic');
    const old = within((await panel.findByText(/^Test TOEIC/)).closest('li') as HTMLElement);
    expect(old.getByText('Sortie du registre officiel.')).toBeInTheDocument();
    expect(old.queryByRole('button', { name: /^Je la prévois/ })).not.toBeInTheDocument();

    await user.clear(panel.getByLabelText('Rechercher'));
    await user.type(panel.getByLabelText('Rechercher'), 'zythologie');
    expect(await panel.findByText(/Aucune certification ne correspond/)).toBeInTheDocument();
  });
});

describe('the simulated API', () => {
  it('refuses to advise without a key, and keeps everything as it was', async () => {
    db().settings.mockMode = false;
    await api.put('/certifications/RS6894', { status: 'planned' });
    const refused = await recommend().catch((error: unknown) => error);
    expect((refused as ApiError).code).toBe('AI_NOT_CONFIGURED');
    const after = await overview();
    expect(idsOf(after, 'planned')).toEqual(['RS6894']);
    expect(after.outdated).toBe(true);
  });

  it('refuses unknown certifications, statuses and searches that are too short', async () => {
    const failure = (action: Promise<unknown>) =>
      action.then(
        () => null,
        (error: ApiError) => [error.status, Object.keys(error.details ?? {})],
      );
    expect(await failure(api.put('/certifications/RS0', { status: 'planned' }))).toEqual([404, []]);
    expect(await failure(api.put('/certifications/cka', { status: 'suggested' }))).toEqual([
      422,
      ['status'],
    ]);
    expect(await failure(api.delete('/certifications/cka'))).toEqual([404, []]);
    expect(await failure(api.get('/certifications/search', { query: { q: 'p' } }))).toEqual([
      422,
      ['q'],
    ]);
  });
});
