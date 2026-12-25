/**
 * Page Compétences : la priorité et sa raison, le plan que l'on coche jusqu'à
 * « acquise », le tri au clavier, la fiche, et chaque état de la page.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import { queryKeys } from '../../api/keys';
import { sendAnswer } from '../../api/interviews';
import type {
  Application,
  MockInterviewStart,
  Profile,
  Skill,
  SkillsOverview,
} from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AutoReadingProvider } from '../ai/AutoReading';
import { SkillsPage } from './SkillsPage';

/** Ajoute une annonce déjà lue. */
async function readOffer(company: string, offer_text: string) {
  const { id } = await api.post<Application>('/applications', {
    company,
    job_title: 'Développeur',
    offer_text,
  });
  await api.post(`/applications/${id}/analyze`);
}

/** Lit l'annonce d'Océane Logistique (Kubernetes exigé, Anglais apprécié). */
async function readDemoOffer() {
  const offer = db().applications.find((application) => application.offer_text);
  await api.post(`/applications/${offer!.id}/analyze`);
}

function open(route = '/app/skills') {
  return renderWithProviders(
    <AutoReadingProvider>
      <SkillsPage />
    </AutoReadingProvider>,
    { route },
  );
}

const skillOf = async (key: string) =>
  (await api.get<SkillsOverview>('/skills')).items.find((skill) => skill.key === key);
const region = async (name: string | RegExp) =>
  within((await screen.findByRole('heading', { name })).closest('section')!);

beforeEach(async () => {
  localStorage.clear();
  await loginAsDemo();
});

describe('the skill to work on first', () => {
  it('is the one most offers ask for, with the reason and the offers', async () => {
    await readDemoOffer();
    await readOffer('Nordlys', 'Kubernetes et AWS.');
    open();

    const focus = await region(/^À travailler d'abord.*Kubernetes$/);
    expect(focus.getByText("Toutes vos annonces l'exigent.")).toBeInTheDocument();
    const offer = await focus.findByRole('link', { name: 'Océane Logistique' });
    expect(offer).toHaveAttribute('href', expect.stringMatching(/^\/app\/applications\/.+/));
    expect(focus.getByRole('link', { name: 'Nordlys' })).toBeInTheDocument();

    const next = await region('À développer ensuite');
    expect(next.getByText('AWS')).toBeInTheDocument();
    expect(next.queryByText('Kubernetes')).not.toBeInTheDocument();
    expect((await region('Acquises')).getByText('Rust')).toBeInTheDocument();
  });

  it('starts with its plan, checked step by step until it is acquired', async () => {
    await readDemoOffer();
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));

    const title = await screen.findByRole('heading', { name: /^En cours.*Kubernetes$/ });
    expect(title).toHaveFocus();
    const steps = await screen.findAllByRole('checkbox');
    expect(steps).toHaveLength(5);
    // Seule l'étape en cours montre son détail.
    expect(screen.getByText(/Écrivez ce que vous savez déjà/)).toBeInTheDocument();
    expect(screen.queryByText(/Suivez un cours d'introduction/)).not.toBeInTheDocument();

    // Cochées d'affilée, sans attendre le serveur.
    for (const step of steps) await user.click(step);
    expect(await screen.findByText('Toutes les étapes sont faites.')).toBeInTheDocument();
    await waitFor(async () =>
      expect((await skillOf('kubernetes'))?.plan?.steps.every((step) => step.done)).toBe(true),
    );

    await user.click(screen.getByRole('button', { name: 'Marquer acquise' }));
    expect(await screen.findByText('Kubernetes rejoint votre profil.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /d'abord.*Anglais$/ })).toHaveFocus();
    expect((await region('Acquises')).getByText('Kubernetes')).toBeInTheDocument();
    expect((await api.get<Profile>('/profile')).skills).toContain('Kubernetes');
  });

  it('asks for no plan by itself when the automatic AI is off', async () => {
    await readDemoOffer();
    await api.patch('/ai/settings', { auto_analysis: false });
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));
    const create = await screen.findByRole('button', { name: 'Créer mon plan' });
    expect((await skillOf('kubernetes'))?.plan).toBeNull();

    await user.click(create);
    expect(await screen.findAllByRole('checkbox')).toHaveLength(5);
  });

  it('keeps the skill in progress when the plan fails, and tries again', async () => {
    await readDemoOffer();
    const error = { code: 'AI_PROVIDER_ERROR', message: 'Gemini ne répond pas.', details: null };
    server.use(
      http.post('/api/skills/:key/plan', () => HttpResponse.json({ error }, { status: 503 }), {
        once: true,
      }),
    );
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini ne répond pas.');
    expect(screen.getByRole('heading', { name: /^En cours.*Kubernetes$/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findAllByRole('checkbox')).toHaveLength(5);
  });

  it('comes back when the change is refused', async () => {
    await readDemoOffer();
    server.use(http.patch('/api/skills/:key', () => HttpResponse.error()));
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Écarter' }));
    expect(await screen.findByText(/Impossible de joindre le serveur/)).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: /^À travailler d'abord.*Kubernetes$/ }),
    ).toBeInTheDocument();
  });
});

describe('a long list', () => {
  it('shows five skills, and is sorted without leaving the keyboard', async () => {
    db().applications = [];
    await readOffer('Nordlys', 'Kubernetes, AWS, Azure, Linux, Python, Java, React et GraphQL.');
    const { user } = open();
    const list = await region('À développer ensuite');
    const names = () => list.getAllByRole('listitem').map((row) => row.querySelector('a')?.text);
    const before = names();
    expect(before).toHaveLength(5);

    const [, second, third] = list.getAllByRole('listitem');
    within(second!)
      .getByRole('button', { name: /^Je l'ai déjà/ })
      .focus();
    const following = within(third!).getByRole('button', { name: /^Je l'ai déjà/ });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(names()).not.toContain(before[1]));
    // La ligne suivante a pris sa place, et le focus avec elle.
    expect(following).toHaveFocus();
    expect(names()).toHaveLength(5);

    await user.click(list.getByRole('button', { name: 'Afficher la suivante' }));
    expect(names()).toHaveLength(6);
    await user.click(list.getByRole('button', { name: 'Réduire la liste' }));
    expect(names()).toHaveLength(5);
  });
});

describe('the sheet of a skill', () => {
  it('opens from an address, and changes the status', async () => {
    const { user } = open('/app/skills?skill=rust');
    const sheet = within(await screen.findByRole('dialog', { name: 'Rust' }));
    const status = sheet.getByRole('combobox', { name: 'Statut' });
    expect(status).toHaveValue('acquired');
    expect(sheet.getByText('Elle est dans votre profil.')).toBeInTheDocument();

    await user.selectOptions(status, 'Écartée');
    expect(await screen.findByText('Rust est écartée.')).toBeInTheDocument();
    await user.click(await sheet.findByRole('button', { name: "Revenir à l'automatique" }));
    await waitFor(() => expect(status).toHaveValue('acquired'));
    expect(status).toHaveFocus();

    await user.click(sheet.getByRole('button', { name: 'Fermer le panneau' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('warns that a new plan replaces the old one', async () => {
    await api.post<Skill>('/skills', { name: 'Scala' });
    await api.post('/skills/scala/plan');
    await api.patch('/skills/scala', { steps_done: [true, false, false, false, false] });
    const { user } = open('/app/skills?skill=scala');
    const sheet = within(await screen.findByRole('dialog', { name: 'Scala' }));
    // Dans la fiche, chaque étape montre son détail.
    expect(sheet.getByText(/Suivez un cours d'introduction/)).toBeInTheDocument();

    await user.click(sheet.getByRole('button', { name: 'Refaire le plan' }));
    const warning = within(screen.getByRole('dialog', { name: 'Refaire ce plan ?' }));
    expect(warning.getByText(/remplace l'ancien et ses cases cochées/)).toBeInTheDocument();
    await user.click(warning.getByRole('button', { name: 'Annuler' }));
    expect(sheet.getAllByRole('checkbox')[0]).toBeChecked();

    await user.click(sheet.getByRole('button', { name: 'Refaire le plan' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Refaire ce plan ?' })).getByRole('button', {
        name: 'Refaire le plan',
      }),
    );
    await waitFor(() => expect(sheet.getAllByRole('checkbox')[0]).not.toBeChecked());
  });

  it('adds a skill by hand, then takes it away', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Ajouter une compétence' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Ajouter une compétence' }));
    await user.click(drawer.getByRole('button', { name: 'Ajouter la compétence' }));
    expect(drawer.getByText('Écrivez le nom de la compétence.')).toBeInTheDocument();
    await user.type(drawer.getByRole('textbox', { name: 'Compétence' }), 'Scala');
    await user.click(drawer.getByRole('radio', { name: 'En cours' }));
    await user.click(drawer.getByRole('button', { name: 'Ajouter la compétence' }));

    expect(await screen.findByText('Scala est dans votre suivi.')).toBeInTheDocument();
    await user.click(await screen.findByRole('link', { name: 'Ouvrir la fiche' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Scala' }));
    await user.click(sheet.getByRole('button', { name: 'Retirer de mon suivi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await skillOf('scala')).toBeUndefined();
  });
});

describe('practising a skill', () => {
  /** Simulation sur Anglais et Scala, arrêtée après une réponse à chacune. */
  async function practise(answer: string) {
    const { interview } = await api.post<MockInterviewStart>('/mock-interviews', {
      kind: 'mixed',
      difficulty: 'easy',
      focus_skills: ['Anglais', 'Scala'],
    });
    for (const index of [0, 1, 2])
      await sendAnswer(interview.id, index, { kind: 'text', text: answer });
    await api.post(`/mock-interviews/${interview.id}/finish`);
  }

  it('starts from the current skill, then shows the last score and the best one', async () => {
    await readDemoOffer();
    await api.post<Skill>('/skills', { name: 'Scala', status: 'learning' });
    const { unmount } = open();
    const before = await region(/^En cours.*Scala$/);
    expect(before.queryByText('sur 100')).not.toBeInTheDocument();
    expect(before.getByRole('link', { name: "M'entraîner" })).toHaveAttribute(
      'href',
      '/app/interviews?skill=Scala',
    );
    unmount();

    await practise("J'ai réduit le temps de réponse de 2 s à 200 ms : un résultat mesuré.");
    await practise('Oui, un peu.');
    open();
    const focus = await region(/^En cours.*Scala$/);
    expect(focus.getByText('40')).toBeInTheDocument();
    expect(focus.getByText(/^Dernière note, aujourd.hui$/)).toBeInTheDocument();
    expect(focus.getByText('2 entraînements, 62 au mieux')).toBeInTheDocument();
    // Dans une liste, la note suit le nom.
    const row = (await region('À développer')).getAllByRole('listitem').at(-1)!;
    expect(row).toHaveTextContent('Anglais, dernière note en simulation : 40sur 100');
  });

  it('is offered for any skill but a discarded one', async () => {
    const { user } = open('/app/skills?skill=rust');
    const sheet = within(await screen.findByRole('dialog', { name: 'Rust' }));
    expect(sheet.getByRole('link', { name: "M'entraîner" })).toBeInTheDocument();
    await user.selectOptions(sheet.getByRole('combobox', { name: 'Statut' }), 'Écartée');
    await waitFor(() =>
      expect(sheet.queryByRole('link', { name: "M'entraîner" })).not.toBeInTheDocument(),
    );
  });
});

describe('each state of the page', () => {
  it('waits for a Gemini key to read the offers', async () => {
    db().settings.mockMode = false;
    open();
    // Les certifications rappellent aussi la clé, à côté de leur propre bouton.
    const notice = await screen.findByText(/Une annonce attend votre clé Gemini pour être lue/);
    expect(within(notice).getByRole('link', { name: 'Ajouter ma clé Gemini' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
  });

  it('offers to read them when the automatic AI is off', async () => {
    await api.patch('/ai/settings', { auto_analysis: false });
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Lire maintenant' }));
    expect(
      await screen.findByRole('heading', { name: /^À travailler d'abord.*Kubernetes$/ }),
    ).toBeInTheDocument();
  });

  it('is glad when nothing is missing', async () => {
    db().applications = [];
    await readOffer('Nordlys', 'Rust et Docker.');
    open();
    expect(
      await screen.findByRole('heading', {
        name: 'Vous avez tout ce que vos annonces demandent.',
      }),
    ).toBeInTheDocument();
  });

  it('invites to add an offer when there is none', async () => {
    db().applications = [];
    open();
    expect(
      await screen.findByRole('heading', { name: /Quelle compétence travailler d'abord/ }),
    ).toBeInTheDocument();
    expect((await region('Acquises')).getByText('Rust')).toBeInTheDocument();
  });

  it('invites to begin when there is nothing at all', async () => {
    const s = db();
    s.applications = [];
    s.stories = [];
    for (const profile of Object.values(s.profiles)) profile.skills = [];
    open();
    expect(await screen.findByText("Aucune compétence pour l'instant.")).toBeInTheDocument();
  });

  it('says so when the skills cannot be loaded', async () => {
    server.use(http.get('/api/skills', () => HttpResponse.error()));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Impossible de joindre/);
  });
});

it('drops the cached profile, so its form cannot erase an acquired skill', async () => {
  await readDemoOffer();
  const { user, queryClient } = open();
  // Vu plus tôt sur le tableau de bord : un profil sans Kubernetes.
  queryClient.setQueryData(queryKeys.profile, await api.get<Profile>('/profile'));
  await user.click(await screen.findByRole('button', { name: "Je l'ai déjà" }));
  await screen.findByText('Kubernetes rejoint votre profil.');
  expect(queryClient.getQueryData(queryKeys.profile)).toBeUndefined();
});
