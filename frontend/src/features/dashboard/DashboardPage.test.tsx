/**
 * Tableau de bord : les priorités du jour, ce qui vient ensuite sans rien
 * répéter, et la version des personnes en poste.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { Application, Profile, ProfileInput } from '../../api/types';
import { addDaysValue, todayValue } from '../../lib/dates';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { DashboardPage } from './DashboardPage';

const inDays = (days: number) => addDaysValue(todayValue(), days);

function open() {
  return renderWithProviders(<DashboardPage />, { route: '/app' });
}

/** Les phrases des priorités, dans l'ordre affiché. */
async function sentences() {
  const block = await screen.findByRole('region', { name: 'Priorités du jour' });
  const links = await within(block).findAllByRole('link');
  return links.map((link) => document.getElementById(link.getAttribute('aria-describedby')!)!);
}

const dueApplication = (company: string, days: number) =>
  api.post<Application>('/applications', {
    company,
    job_title: 'Développeuse',
    status: 'applied',
    follow_up_at: inDays(days),
  });

async function changeProfile(change: Partial<ProfileInput>) {
  const { updated_at: _ignored, ...profile } = await api.get<Profile>('/profile');
  await api.put('/profile', { ...profile, ...change });
}

/** Retire ce qui appelle une action dans les données de démonstration. */
function nothingToDo() {
  const s = db();
  s.realInterviews = [];
  for (const application of s.applications) application.follow_up_at = null;
}

beforeEach(async () => {
  await loginAsDemo();
});

describe('the priorities of the day', () => {
  it('are sentences with one button each, the most useful first', async () => {
    open();
    const [prep, followUp, ...rest] = await sentences();
    expect(prep).toHaveTextContent('Préparez votre entretien chez Océane Logistique.');
    expect(followUp).toHaveTextContent('Relancez Brume Studio.');
    expect(rest).toHaveLength(0);

    const ocean = db().applications.find((a) => a.company === 'Océane Logistique')!;
    expect(screen.getByRole('link', { name: "M'entraîner" })).toHaveAttribute(
      'href',
      `/app/interviews?kind=technical&application=${ocean.id}`,
    );
    // Tout est déjà dit : rien ne se répète plus bas.
    expect(screen.queryByRole('heading', { name: 'Ensuite' })).not.toBeInTheDocument();
  });

  it('leave the rest below, and a postponed follow-up goes away', async () => {
    await dueApplication('Nordlys', -4);
    for (const company of ['Cap Horn', 'Dune', 'Estran']) await dueApplication(company, 0);
    const { user } = open();
    expect((await sentences()).map((s) => s.textContent)).toEqual([
      'Préparez votre entretien chez Océane Logistique.',
      'Relancez Nordlys.',
      'Relancez Brume Studio.',
    ]);

    const next = within(screen.getByRole('region', { name: 'Ensuite' }));
    expect(next.queryByText('Nordlys')).not.toBeInTheDocument();
    expect(next.queryByText('Prochains entretiens')).not.toBeInTheDocument();
    expect(next.getAllByRole('listitem')).toHaveLength(3);
    await user.click(next.getAllByRole('button', { name: "Reporter d'une semaine" })[0]!);
    expect(
      await screen.findByText("Relance de Cap Horn reportée d'une semaine."),
    ).toBeInTheDocument();
    await waitFor(() => expect(next.queryByText('Cap Horn')).not.toBeInTheDocument());
  });

  it('drop a message once it is written, and keep the follow-up to postpone', async () => {
    const brume = db().applications.find((a) => a.company === 'Brume Studio')!;
    await api.post(`/applications/${brume.id}/messages`, { kind: 'follow_up' });
    open();
    expect((await sentences()).map((s) => s.textContent)).toEqual([
      'Préparez votre entretien chez Océane Logistique.',
    ]);
    const next = within(screen.getByRole('region', { name: 'Ensuite' }));
    expect(next.getByRole('link', { name: 'Brume Studio' })).toBeInTheDocument();
  });

  it('show three follow-ups at most, and lead to the others', async () => {
    for (const company of ['A', 'B', 'C', 'D', 'E', 'F']) await dueApplication(company, 0);
    open();
    const next = within(await screen.findByRole('region', { name: 'Ensuite' }));
    expect(next.getAllByRole('listitem')).toHaveLength(3);
    expect(next.getByRole('link', { name: 'Voir les 7 relances' })).toHaveAttribute(
      'href',
      expect.stringContaining('follow_up=due'),
    );
  });

  it('say in one sentence that nothing is urgent', async () => {
    nothingToDo();
    open();
    const block = await screen.findByRole('region', { name: 'Priorités du jour' });
    expect(within(block).getByText("Rien d'urgent aujourd'hui.")).toBeInTheDocument();
    expect(within(block).queryByRole('link')).not.toBeInTheDocument();
  });

  it('never hide the rest of the page when they fail', async () => {
    server.use(
      http.get('/api/priorities', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Une erreur est survenue.', details: null } },
          { status: 500 },
        ),
      ),
    );
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur est survenue.');
    const next = within(screen.getByRole('region', { name: 'Ensuite' }));
    expect(next.getByText('Océane Logistique')).toBeInTheDocument();
    expect(next.getByText('Brume Studio')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Où vous en êtes' })).toBeInTheDocument();
  });

  it('ask for the skills of an empty profile, once', async () => {
    nothingToDo();
    await changeProfile({ skills: [], target_role: null });
    open();
    expect(await screen.findByRole('link', { name: 'Compléter mon profil' })).toHaveAttribute(
      'href',
      '/app/settings?section=profile',
    );
    expect(screen.queryByText('Définissez votre cap')).not.toBeInTheDocument();
  });
});

describe('the dashboard of an employed person', () => {
  it('puts the week first, and still shows an interview to prepare', async () => {
    await changeProfile({ situation: 'employed', skills: [] });
    const { user } = open();
    const [prep] = await sentences();
    expect(prep).toHaveTextContent('Préparez votre entretien chez Océane Logistique.');

    const week = within(await screen.findByRole('region', { name: 'Cette semaine' }));
    await user.type(week.getByLabelText('Votre note'), "J'ai automatisé un rapport.");
    await user.click(week.getByRole('button', { name: 'Noter dans mon journal' }));
    expect(await screen.findByText('Note ajoutée au journal de bord.')).toBeInTheDocument();
    // Le profil vide n'est pas une urgence pour tenir son journal.
    expect(screen.queryByRole('link', { name: 'Compléter mon profil' })).not.toBeInTheDocument();
  });
});
