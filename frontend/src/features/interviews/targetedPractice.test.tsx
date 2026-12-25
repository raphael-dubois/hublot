/**
 * S'entraîner sur une compétence : la choisir dans la préparation, lire sa note
 * dans le bilan, puis la marquer acquise ou recommencer.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import { sendAnswer } from '../../api/interviews';
import type {
  MockInterview,
  MockInterviewCreate,
  MockInterviewStart,
  Note,
  Paginated,
  Profile,
} from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { InterviewsPage } from './InterviewsPage';
import { ResultsPage } from './ResultsPage';

const PRECISE =
  "Chez Acme, la situation était tendue : la mise en production prenait 2 heures. J'ai automatisé les vérifications et formé l'équipe. Résultat : 10 minutes, et plus un seul échec en 6 mois.";

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

function open(route: string) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/app/interviews" element={<InterviewsPage />} />
        <Route path="/app/interviews/:id/results" element={<ResultsPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Address />
    </>,
    { route },
  );
}

const interviews = async () => (await api.get<Paginated<MockInterview>>('/mock-interviews')).items;
const preparation = async () =>
  within(await screen.findByRole('dialog', { name: 'Préparer une simulation' }));
const focusGroup = { name: /^Compétences à travailler/ };

/** Simulation menée à son terme, avec la même réponse partout. */
async function finished(answer: string, fields: Partial<MockInterviewCreate> = {}) {
  const { interview } = await api.post<MockInterviewStart>('/mock-interviews', {
    kind: 'mixed',
    difficulty: 'easy',
    question_count: 3,
    ...fields,
  });
  for (const index of [0, 1, 2])
    await sendAnswer(interview.id, index, { kind: 'text', text: answer });
  await api.post(`/mock-interviews/${interview.id}/finish`);
  return `/app/interviews/${interview.id}/results`;
}

beforeEach(async () => {
  await loginAsDemo();
});

describe('the preparation', () => {
  it('starts with the skill the person comes from', async () => {
    const { user } = open('/app/interviews?skill=Kubernetes');
    const prep = await preparation();
    const [first] = prep.getAllByRole('group');
    expect(first).toHaveAccessibleName(/^Compétences à travailler/);
    expect(prep.getByRole('checkbox', { name: 'Kubernetes' })).toBeChecked();
    expect(prep.getByRole('radio', { name: /^Entretien mixte/ })).toBeChecked();

    await user.click(prep.getByRole('radio', { name: /^Par écrit/ }));
    await user.click(prep.getByRole('button', { name: 'Entrer dans la salle' }));
    await waitFor(async () =>
      expect((await interviews())[0]).toMatchObject({
        kind: 'mixed',
        status: 'in_progress',
        focus_skills: ['Kubernetes'],
      }),
    );
  });

  it('takes up to three skills, the ones to develop first', async () => {
    for (const name of ['Kubernetes', 'Scala']) await api.post('/skills', { name });
    await api.post('/skills', { name: 'Anglais', status: 'learning' });
    const { user } = open('/app/interviews?new=1');
    const prep = await preparation();
    const group = within(await prep.findByRole('group', focusGroup));
    const names = () =>
      group.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent);
    await waitFor(() => expect(names()).toEqual(['Anglais', 'Kubernetes', 'Scala']));

    // Les compétences acquises suivent, à la demande.
    await user.click(group.getByRole('button', { name: /^\d+ de plus$/ }));
    expect(names()).toContain('Rust');
    for (const name of ['Anglais', 'Scala', 'Rust'])
      await user.click(group.getByRole('checkbox', { name }));
    expect(group.getByRole('checkbox', { name: 'Kubernetes' })).toBeDisabled();
    // Repliée, la liste garde ce qui est choisi.
    await user.click(group.getByRole('button', { name: 'Réduire la liste' }));
    expect(names()).toEqual(['Anglais', 'Kubernetes', 'Scala', 'Rust']);

    // Une question par compétence, en plus de l'accueil.
    const count = prep.getByRole('spinbutton', { name: 'Nombre de questions' });
    await user.clear(count);
    await user.type(count, '3');
    await user.click(prep.getByRole('button', { name: 'Entrer dans la salle' }));
    expect(prep.getByText('Choisissez entre 4 et 12 questions.')).toBeInTheDocument();
    await user.click(group.getByRole('checkbox', { name: 'Rust' }));
    expect(group.getByRole('checkbox', { name: 'Kubernetes' })).toBeEnabled();
    expect(prep.getByText('Entre 3 et 12.')).toBeInTheDocument();
  });

  it('stays as it was without a skill to choose', async () => {
    const s = db();
    s.applications = [];
    s.stories = [];
    for (const profile of Object.values(s.profiles)) profile.skills = [];
    const { user } = open('/app/interviews?new=1');
    const prep = await preparation();
    await waitFor(() => expect(prep.queryByRole('group', focusGroup)).not.toBeInTheDocument());
    await user.click(prep.getByRole('button', { name: 'Entrer dans la salle' }));
    await waitFor(async () =>
      expect((await interviews())[0]).toMatchObject({ kind: 'hr', focus_skills: [] }),
    );
  });

  it('still opens the room when the skills cannot be loaded', async () => {
    server.use(http.get('/api/skills', () => HttpResponse.error()));
    open('/app/interviews?skill=Kubernetes');
    const prep = await preparation();
    expect(await prep.findByRole('alert')).toHaveTextContent(/Impossible de joindre/);
    expect(prep.getByRole('checkbox', { name: 'Kubernetes' })).toBeChecked();
    expect(prep.getByRole('button', { name: 'Entrer dans la salle' })).toBeEnabled();
  });
});

describe('the results', () => {
  const results = async () =>
    within(
      (await screen.findByRole('heading', { name: 'Compétences travaillées' })).closest('section')!,
    );

  it('lets the person mark a skill as acquired after a good score', async () => {
    await api.post('/skills', { name: 'Kubernetes', status: 'learning' });
    const { user } = open(await finished(PRECISE, { focus_skills: ['Kubernetes', 'Rust'] }));
    const section = await results();
    expect(section.getByText(/^Vos exemples prouvent la compétence Kubernetes/)).toBeVisible();
    expect(await section.findByRole('link', { name: 'Kubernetes' })).toHaveAttribute(
      'href',
      '/app/skills?skill=kubernetes',
    );
    // Rust est déjà au profil : rien à faire de plus.
    expect(section.getAllByText('Acquise')).toHaveLength(1);

    await user.click(section.getByRole('button', { name: /^Marquer acquise.*Kubernetes$/ }));
    expect(await screen.findByText('Kubernetes rejoint votre profil.')).toBeInTheDocument();
    await waitFor(() => expect(section.getAllByText('Acquise')).toHaveLength(2));
    expect(section.getAllByText('Acquise')[0]).toHaveFocus();
    expect((await api.get<Profile>('/profile')).skills).toContain('Kubernetes');
  });

  it('offers to practise again after a low score', async () => {
    const { user } = open(await finished('Oui, un peu.', { focus_skills: ['Kubernetes'] }));
    const section = await results();
    expect(section.getByText(/Préparez une situation vécue/)).toBeInTheDocument();
    expect(section.queryByRole('button', { name: /^Marquer acquise/ })).not.toBeInTheDocument();
    await user.click(section.getByRole('link', { name: /^M'entraîner encore.*Kubernetes$/ }));
    expect((await preparation()).getByRole('checkbox', { name: 'Kubernetes' })).toBeChecked();
  });

  it('give no score to a skill the interview did not cover', async () => {
    // Trois questions, accueil compris : la troisième compétence n'a pas la sienne.
    const focus_skills = ['Kubernetes', 'Rust', 'Anglais'];
    open(await finished(PRECISE, { focus_skills }));
    const section = await results();
    expect(section.getAllByText('Sans note')).toHaveLength(1);
    expect(section.getByText("L'entretien ne l'a pas abordée.")).toBeInTheDocument();
    expect(
      section.getByRole('link', { name: /^M'entraîner encore.*Anglais$/ }),
    ).toBeInTheDocument();
  });

  it('keeps the skills in the journal, and when the interview is done again', async () => {
    const { user } = open(await finished('Oui, un peu.', { focus_skills: ['Kubernetes'] }));
    await results();
    await user.click(screen.getByRole('button', { name: /^Enregistrer ce bilan/ }));
    await screen.findByRole('button', { name: 'Bilan enregistré dans le journal' });
    const notes = await api.get<Paginated<Note>>('/notes');
    expect(notes.items[0]?.content).toContain('Compétences travaillées :\n- Kubernetes : 40/100.');

    await user.click(screen.getByRole('button', { name: 'Refaire un entretien' }));
    await waitFor(() => expect(screen.getByTestId('address')).not.toHaveTextContent(/results$/));
    const again = (await interviews()).find(({ status }) => status === 'in_progress');
    expect(again?.focus_skills).toEqual(['Kubernetes']);
  });

  it('do not change without a chosen skill', async () => {
    open(await finished('Oui, un peu.'));
    expect(await screen.findByRole('heading', { name: 'Critère par critère' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Compétences travaillées' }),
    ).not.toBeInTheDocument();
  });
});
