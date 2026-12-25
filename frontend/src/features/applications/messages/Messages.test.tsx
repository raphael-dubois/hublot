/**
 * Section « Messages » : le bon message au bon moment, la lettre que l'on corrige
 * sans perdre une frappe, la nouvelle version, l'envoi, et chaque échec.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api/client';
import { useApplication } from '../../../api/applications';
import type { Application, ApplicationMessage, Paginated } from '../../../api/types';
import { addDaysValue, todayValue } from '../../../lib/dates';
import { db } from '../../../mocks/db';
import { server } from '../../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import { Messages } from './Messages';

/** Comme dans la fiche : la candidature suit le cache. */
function Page({ id }: { id: string }) {
  const { data } = useApplication(id);
  return data ? <Messages application={data} /> : null;
}

const idOf = (company: string) => db().applications.find((a) => a.company === company)!.id;

function open(company: string) {
  const id = idOf(company);
  const saved = async () =>
    (await api.get<Paginated<ApplicationMessage>>(`/applications/${id}/messages`)).items;
  return { ...renderWithProviders(<Page id={id} />), id, saved };
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const letter = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });

beforeEach(loginAsDemo);

describe('the register', () => {
  it.each([
    ['Brume Studio', /^Relance prévue hier/, 'Écrire ma relance'],
    ['Océane Logistique', /^Entretien il y a 4 jours/, 'Écrire mon remerciement'],
    ['Cartographe', /^Candidature à envoyer/, 'Écrire ma lettre'],
    ['Marée Haute', /^Lettre de motivation$/, 'Écrire ma lettre'],
  ])('starts with what makes sense now for %s', async (company, reason, action) => {
    open(company);
    const rows = await screen.findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    const first = within(rows[0]!);
    expect(first.getByText(reason)).toBeInTheDocument();
    expect(first.getByRole('button', { name: action })).toBeInTheDocument();
  });

  it('writes nothing before being asked, then opens what is written', async () => {
    const { user, saved } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    expect((await letter()).value).toMatch(/^Bonjour,\n\n.*au poste de Développeur API/);
    await user.click(await button('Fermer le panneau'));

    expect(screen.queryByText(/^Relance prévue/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Version du/)).toBeInTheDocument();
    await user.click(await button('Ouvrir ma relance'));
    expect(await letter()).toBeInTheDocument();
    expect(await saved()).toHaveLength(1);
  });
});

describe('the letter', () => {
  it('keeps every keystroke while corrections are being saved', async () => {
    const { user, saved } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    const field = await letter();
    const subject = screen.getByRole('textbox', { name: 'Objet' });
    await user.clear(subject);
    await user.clear(field);
    expect(screen.getByText("Un message vide n'est pas enregistré.")).toBeInTheDocument();
    await user.type(field, 'Bonjour Claire,');
    expect(screen.getByText('Enregistrement…')).toBeInTheDocument();
    expect(await screen.findByText('Enregistré', {}, { timeout: 3000 })).toBeInTheDocument();

    // La suite est encore à l'écran, espace final compris, quand la réponse arrive.
    await user.type(field, ' je pense à vous. ');
    await user.click(await button('Fermer le panneau'));
    await waitFor(async () =>
      expect((await saved())[0]).toMatchObject({
        subject: null,
        body: 'Bonjour Claire, je pense à vous.',
      }),
    );
    await user.click(await button('Ouvrir ma relance'));
    expect((await letter()).value).toBe('Bonjour Claire, je pense à vous. ');
  });

  it('comes back as it was saved when it is closed empty', async () => {
    const { user, saved } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    const field = await letter();
    const { value } = field;
    await user.clear(field);
    await user.click(await button('Fermer le panneau'));
    await user.click(await button('Ouvrir ma relance'));
    expect((await letter()).value).toBe(value);
    expect((await saved())[0]?.body).toBe(value);
  });

  it('says when a correction is not saved, and tries again', async () => {
    const { user, saved } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    server.use(http.patch('/api/messages/:id', () => HttpResponse.error(), { once: true }));
    await user.type(await letter(), ' Merci');
    await user.tab();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Vos corrections ne sont pas enregistrées.');
    expect((await letter()).value).toMatch(/Merci$/);

    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Enregistré')).toBeInTheDocument();
    expect((await saved())[0]?.body).toMatch(/Merci$/);
  });

  it('is written again on request, from the corrected text, and the old one stays', async () => {
    const { user, saved } = open('Cartographe');
    await user.click(await button('Écrire ma lettre'));
    await user.type(await letter(), ' Corrigée.');

    const asked: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET')
        asked.push(`${request.method} ${new URL(request.url).pathname}`);
    });
    await user.type(screen.getByLabelText('Une autre version'), 'Plus court{Enter}');
    const versions = await screen.findByRole('combobox', { name: 'Version' });
    server.events.removeAllListeners();
    expect(asked).toEqual([
      expect.stringMatching(/^PATCH .*\/messages\//),
      expect.stringMatching(/^POST .*\/messages$/),
    ]);
    expect((await letter()).value).not.toContain('Corrigée.');
    expect(screen.getByLabelText('Une autre version')).toHaveValue('');

    await user.selectOptions(versions, within(versions).getByText(/^Version 1,/));
    expect((await letter()).value).toContain('Corrigée.');
    // Hublot repart toujours de la dernière version.
    expect(screen.queryByLabelText('Une autre version')).not.toBeInTheDocument();

    await user.click(await button('Supprimer ce message'));
    await user.click(await button('Supprimer le message'));
    await waitFor(async () => expect(await saved()).toHaveLength(1));
    expect((await letter()).value).not.toContain('Corrigée.');
  });
});

describe('sending', () => {
  it('copies a follow-up, then postpones the next one', async () => {
    const { user, id } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    const { value } = await letter();
    expect(screen.queryByRole('button', { name: "Reporter d'une semaine" })).toBeNull();
    await user.click(await button('Copier'));
    expect(await button('Copié')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(value);

    await user.click(await button("Reporter d'une semaine"));
    expect(await screen.findByText(/^Prochaine relance le/)).toHaveFocus();
    const { follow_up_at } = await api.get<Application>(`/applications/${id}`);
    expect(follow_up_at).toBe(addDaysValue(todayValue(), 7));
  });

  it('opens the mail app with the whole message, or copies what is too long', async () => {
    const { user } = open('Cartographe');
    await user.click(await button('Écrire ma lettre'));
    const mail = await screen.findByRole('link', { name: 'Ouvrir dans ma messagerie' });
    expect(mail).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:\?subject=.*&body=Bonjour/),
    );

    const field = await letter();
    await user.click(field);
    await user.paste('é'.repeat(500));
    const copy = screen.getByRole('link', { name: 'Copier et ouvrir ma messagerie' });
    expect(copy).toHaveAttribute('href', expect.not.stringContaining('body='));
    const denied = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error());
    await user.click(copy);
    expect(await screen.findByText(/^Votre navigateur refuse la copie/)).toBeInTheDocument();
    denied.mockRestore();
  });
});

describe('when the AI cannot write', () => {
  it('leads to the key when it is missing, and saves nothing', async () => {
    db().settings.mockMode = false;
    const { user, saved } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    const dialog = within(await screen.findByRole('dialog', { name: 'Relance' }));
    expect(await dialog.findByRole('link', { name: 'Ajouter ma clé Gemini' })).toBeInTheDocument();
    expect(await saved()).toHaveLength(0);
  });

  it('keeps the text and the request when a new version fails', async () => {
    const { user } = open('Brume Studio');
    await user.click(await button('Écrire ma relance'));
    const { value } = await letter();
    const outage = { error: { code: 'AI_PROVIDER_ERROR', message: 'Panne.', details: null } };
    server.use(
      http.post(
        '/api/applications/:id/messages',
        () => HttpResponse.json(outage, { status: 503 }),
        {
          once: true,
        },
      ),
    );
    await user.type(screen.getByLabelText('Une autre version'), 'Plus court');
    await user.click(await button('Réécrire'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Panne.');
    expect((await letter()).value).toBe(value);
    expect(screen.getByLabelText('Une autre version')).toHaveValue('Plus court');
    await act(() => user.click(screen.getByRole('button', { name: 'Réessayer' })));
    expect(await screen.findByRole('combobox', { name: 'Version' })).toBeInTheDocument();
  });
});
