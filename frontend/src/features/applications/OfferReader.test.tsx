/**
 * Remplir une candidature en collant l'annonce : ce que Hublot remplit, ce qu'il
 * ne remplace jamais, et ce qui se passe sans IA ou quand elle échoue.
 */
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ApplicationForm } from './ApplicationFormDrawer';

const OFFER = `Développeur API (H/F)

Entreprise : Atelier Nacre
Lieu : Nantes
Contrat : CDI
Salaire : 38-42 k€

Deux jours de télétravail par semaine.`;
const INVITATION = "Collez l'annonce, Hublot AI remplit la suite.";
const FILLED = 'Rempli par Hublot AI';

const offerField = () => screen.getByLabelText<HTMLTextAreaElement>("Texte de l'offre");
const company = () => screen.getByLabelText<HTMLInputElement>(/^Entreprise/);
const jobTitle = () => screen.getByLabelText<HTMLInputElement>(/^Intitulé du poste/);

/** Compte les appels à une route, sans changer sa réponse. */
function countCalls(path: string) {
  const calls = vi.fn();
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname === path) calls();
  });
  return calls;
}
const countReadings = () => countCalls('/api/applications/extract');

async function openForm(onSaved = vi.fn()) {
  const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={onSaved} />);
  await screen.findByText(INVITATION);
  const paste = async (text: string) => {
    await user.click(offerField());
    await user.paste(text);
  };
  return { user, paste, onSaved };
}

beforeEach(async () => {
  server.events.removeAllListeners();
  await loginAsDemo();
});

describe('Coller une annonce', () => {
  it('does not take the cursor from someone already typing', async () => {
    // Les réglages de l'IA arrivent en retard, au milieu d'un mot.
    let answer = () => {};
    const late = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get('/api/ai/settings', async () => {
        await late;
      }),
    );
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={vi.fn()} />);
    await user.type(company(), 'Atelier');
    answer();
    await screen.findByText(INVITATION);
    expect(company()).toHaveFocus();
    await user.keyboard(' Nacre');
    expect(company()).toHaveValue('Atelier Nacre');
  });

  it('fills the empty fields, keeps what the person typed, and saves the text', async () => {
    const { user, paste, onSaved } = await openForm();
    await user.type(screen.getByLabelText('Lieu'), 'Rezé');
    await paste(OFFER);

    expect(
      await screen.findByText("5 champs remplis. Relisez-les avant d'enregistrer."),
    ).toBeInTheDocument();
    expect(company()).toHaveValue('Atelier Nacre');
    expect(company()).toHaveAccessibleDescription(FILLED);
    expect(jobTitle()).toHaveValue('Développeur API');
    expect(screen.getByLabelText('Type de contrat')).toHaveValue('cdi');
    expect(screen.getByLabelText('Télétravail')).toHaveValue('hybrid');
    expect(screen.getByLabelText('Salaire')).toHaveValue('38-42 k€');
    expect(screen.getByLabelText('Lieu')).toHaveValue('Rezé');
    expect(screen.getByLabelText('Lieu')).not.toHaveAccessibleDescription(FILLED);

    // Une valeur corrigée n'est plus celle de Hublot.
    await user.type(company(), ' Ouest');
    expect(company()).not.toHaveAccessibleDescription(FILLED);

    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(db().applications.find((a) => a.company === 'Atelier Nacre Ouest')).toMatchObject({
      job_title: 'Développeur API',
      location: 'Rezé',
      offer_text: OFFER,
      analysis_todo: true,
    });
  });

  it('keeps what is typed while the offer is being read', async () => {
    let answer = () => {};
    server.use(
      http.post('/api/applications/extract', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json({
          company: 'Lue',
          job_title: 'Lu',
          contract_type: null,
          location: null,
          remote_policy: null,
          salary: null,
        });
      }),
    );
    const { user, paste } = await openForm();
    await paste(OFFER);
    expect(await screen.findByText("Hublot AI lit l'annonce…")).toBeInTheDocument();
    await user.type(company(), 'Tapée');
    answer();

    expect(
      await screen.findByText("1 champ rempli. Relisez-le avant d'enregistrer."),
    ).toBeInTheDocument();
    expect(company()).toHaveValue('Tapée');
    expect(jobTitle()).toHaveValue('Lu');
  });

  it('replaces what the first offer filled when another one is pasted', async () => {
    const { user, paste } = await openForm();
    await paste(OFFER);
    await waitFor(() => expect(company()).toHaveValue('Atelier Nacre'));

    await user.clear(offerField());
    await paste(
      'Chargée de communication\n\nEntreprise : Boréal\nUne agence de douze personnes, trois projets par an.',
    );
    await waitFor(() => expect(company()).toHaveValue('Boréal'));
    expect(jobTitle()).toHaveValue('Chargée de communication');
    // La seconde annonce ne parle pas de salaire : celui de la première s'en va.
    expect(screen.getByLabelText('Salaire')).toHaveValue('');
  });

  it('clears the "required" errors it answers', async () => {
    const { user, paste } = await openForm();
    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));
    expect(await screen.findByText("Indiquez le nom de l'entreprise.")).toBeInTheDocument();
    await paste(OFFER);
    await waitFor(() => expect(company()).toHaveValue('Atelier Nacre'));
    expect(screen.queryByText("Indiquez le nom de l'entreprise.")).not.toBeInTheDocument();
  });

  it('waits for a click when automatic AI is off', async () => {
    for (const ai of Object.values(db().ai)) ai.auto_analysis = false;
    const readings = countReadings();
    const { user, paste } = await openForm();
    await paste(OFFER);
    const button = await screen.findByRole('button', { name: 'Remplir le formulaire' });
    expect(readings).not.toHaveBeenCalled();

    await user.click(button);
    await waitFor(() => expect(company()).toHaveValue('Atelier Nacre'));
    expect(readings).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Remplir le formulaire' })).toBeNull();
  });

  it('does not read a few pasted words by itself, nor a text that is too long', async () => {
    const readings = countReadings();
    const { user, paste } = await openForm();
    await paste('Atelier Nacre, Nantes');
    expect(await screen.findByRole('button', { name: 'Remplir le formulaire' })).toBeVisible();

    await user.clear(offerField());
    await paste('annonce '.repeat(6300));
    expect(await screen.findByText('50 000 caractères au maximum.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remplir le formulaire' })).toBeNull();
    expect(readings).not.toHaveBeenCalled();
  });

  it('loses nothing when the AI fails, and can try again', async () => {
    server.use(
      http.post(
        '/api/applications/extract',
        () =>
          HttpResponse.json(
            { error: { code: 'AI_PROVIDER_ERROR', message: 'IA indisponible.', details: null } },
            { status: 503 },
          ),
        { once: true },
      ),
    );
    const { user, paste } = await openForm();
    await paste(OFFER);
    expect(await screen.findByRole('alert')).toHaveTextContent('IA indisponible.');
    expect(screen.getByText('Vous pouvez aussi remplir à la main.')).toBeInTheDocument();
    expect(offerField()).toHaveValue(OFFER);
    expect(company()).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(company()).toHaveValue('Atelier Nacre'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('moves a pasted link to its own field and finds the source', async () => {
    const readings = countReadings();
    const { paste } = await openForm();
    const url = `https://www.linkedin.com/jobs/view/4012345678/?trackingId=${'a'.repeat(60)}`;
    await paste(url);

    expect(
      await screen.findByText("Lien ajouté. Collez aussi le texte de l'annonce."),
    ).toBeInTheDocument();
    expect(offerField()).toHaveValue('');
    expect(screen.getByLabelText("Lien de l'offre")).toHaveValue(url);
    expect(screen.getByLabelText('Source')).toHaveValue('linkedin');
    expect(readings).not.toHaveBeenCalled();
  });
});

describe('Sans clé Gemini', () => {
  it('leaves the form as simple as before', async () => {
    db().settings.mockMode = false;
    const readings = countReadings();
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={vi.fn()} />);
    expect(await screen.findByRole('link', { name: 'Ajouter ma clé Gemini' })).toBeVisible();

    await user.click(offerField());
    await user.paste(OFFER);
    expect(screen.queryByText(INVITATION)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remplir le formulaire' })).toBeNull();
    expect(company().compareDocumentPosition(offerField())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(readings).not.toHaveBeenCalled();
  });
});

describe("Source d'après le lien", () => {
  it('follows the site, but never replaces a choice', async () => {
    const { user } = await openForm();
    const link = screen.getByLabelText("Lien de l'offre");
    const source = screen.getByLabelText('Source');
    await user.type(link, 'https://fr.indeed.com/viewjob?jk=42');
    expect(source).toHaveValue('indeed');
    expect(source).toHaveAccessibleDescription(FILLED);

    await user.clear(link);
    expect(source).toHaveValue('');

    await user.selectOptions(source, 'referral');
    await user.type(link, 'https://www.linkedin.com/jobs/view/42');
    expect(source).toHaveValue('referral');
  });
});

describe('Candidature déjà suivie', () => {
  it('points to the similar application, and still lets the person save', async () => {
    const { user, onSaved } = await openForm();
    const known = db().applications.find((a) => a.company === 'Océane Logistique');
    await user.type(company(), 'Océane Logistique SAS');
    expect(screen.queryByText('Vous suivez peut-être déjà cette offre.')).toBeNull();
    await user.type(jobTitle(), 'Développeuse backend Rust');

    const link = await screen.findByRole('link', {
      name: 'Développeur backend Rust, Océane Logistique',
    });
    expect(link).toHaveAttribute('href', `/app/applications/${known?.id ?? ''}`);
    expect(screen.getByText('Vous suivez peut-être déjà cette offre.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });

  it('does not take the application being saved for a duplicate', async () => {
    // Partie avant l'enregistrement, cette recherche répond après : elle trouve
    // la candidature qui vient d'être créée.
    let answer = () => {};
    server.use(
      http.get(
        '/api/applications/similar',
        async () => {
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
          return HttpResponse.json({ items: [db().applications.at(-1)], total: 1 });
        },
        { once: true },
      ),
    );
    const searches = countCalls('/api/applications/similar');
    const { user, onSaved } = await openForm();
    await user.type(company(), 'Studio Neuf');
    await user.click(jobTitle());
    await user.paste('Chargée de communication');
    await waitFor(() => expect(searches).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    answer();
    // Le panneau met un instant à se fermer : rien ne doit changer d'ici là.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText('Vous suivez peut-être déjà cette offre.')).toBeNull();
    expect(searches).toHaveBeenCalledOnce();
  });
});
