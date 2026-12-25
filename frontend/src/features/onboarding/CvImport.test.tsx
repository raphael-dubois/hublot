/**
 * Import d'un CV, avec le vrai formulaire du profil autour : ce que la personne
 * voit changer, ce qui reste à elle, et ce qui se passe quand rien ne va.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../api/client';
import type { ProfileDraft } from '../../api/types';
import { resetDb } from '../../mocks/db';
import { DEMO_CV } from '../../mocks/features/cvImport';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { CvImport } from './CvImport';
import type { OnboardingValues } from './schema';
import { BackgroundStep } from './steps/BackgroundStep';
import { CapStep } from './steps/CapStep';

const EMPTY: OnboardingValues = {
  display_name: 'Alex Martin',
  situation: 'job_seeking',
  contract_types: [],
  target_role: '',
  experience_level: '',
  location: '',
  interview_language: 'fr',
  current_job: { title: '', company: '', since: '' },
  experiences: [],
  education: [],
  skills: [],
  summary: '',
};

function ProfileForm({ values, onOpenKey }: { values: OnboardingValues; onOpenKey: () => void }) {
  const form = useForm<OnboardingValues>({ defaultValues: values });
  return (
    <FormProvider {...form}>
      <CvImport onOpenKey={onOpenKey} />
      <CapStep />
      <BackgroundStep />
    </FormProvider>
  );
}

function renderForm(values: Partial<OnboardingValues> = {}) {
  const onOpenKey = vi.fn();
  const view = renderWithProviders(
    <ProfileForm values={{ ...EMPTY, ...values }} onOpenKey={onOpenKey} />,
  );
  return { ...view, onOpenKey };
}

const pdf = (content: BlobPart = '%PDF-1.7 un CV', name = 'mon-cv.pdf') =>
  new File([content], name, { type: 'application/pdf' });

const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const panel = () => screen.getByRole('region', { name: 'Partez de votre CV' });

/** Réponse de `POST /api/profile/import`, sans passer par le réseau. */
const answer = (draft: ProfileDraft) => vi.spyOn(api, 'postForm').mockResolvedValue(draft);

beforeEach(async () => {
  await loginAsDemo();
});

describe('CvImport', () => {
  it('fills the form from the chosen PDF and says what was added', async () => {
    const send = answer(DEMO_CV);
    const { user } = renderForm();

    await user.upload(fileInput(), pdf());

    expect(
      await screen.findByText(
        '3 expériences, 2 formations, 8 compétences et 4 autres informations ajoutées.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Poste visé/)).toHaveValue('Développeur backend');
    expect(screen.getByLabelText(/Niveau d'expérience/)).toHaveValue('junior');
    const titles = screen.getAllByLabelText('Intitulé');
    expect(titles).toHaveLength(3);
    expect(titles[1]).toHaveValue('Développeur stagiaire');
    expect(screen.getByRole('button', { name: 'Retirer Linux' })).toBeInTheDocument();
    expect(screen.getByText('mon-cv.pdf')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0]![1].get('file') as File).name).toBe('mon-cv.pdf');
  });

  it('keeps what the person typed, even while the CV is read', async () => {
    let finish: (draft: ProfileDraft) => void = () => {};
    vi.spyOn(api, 'postForm').mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { user } = renderForm({ target_role: 'Architecte', skills: ['rust'] });

    await user.upload(fileInput(), pdf());
    // Annoncé aux lecteurs d'écran, pas seulement affiché.
    expect(await screen.findByText(/Lecture de votre CV/)).toHaveAttribute('role', 'status');
    await user.type(screen.getByLabelText(/Localisation/), 'Brest');
    finish(DEMO_CV);

    expect(await screen.findByText(/7 compétences et 2 autres informations/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Poste visé/)).toHaveValue('Architecte');
    expect(screen.getByLabelText(/Localisation/)).toHaveValue('Brest');
    expect(screen.getAllByRole('button', { name: /^Retirer rust$/i })).toHaveLength(1);
  });

  it('accepts a dropped PDF', async () => {
    answer(DEMO_CV);
    renderForm();
    const dataTransfer = { files: [pdf()], types: ['Files'] };
    fireEvent.dragOver(panel(), { dataTransfer });
    fireEvent.drop(panel(), { dataTransfer });
    expect(await screen.findByText(/ajoutées/)).toBeInTheDocument();
  });

  it('explains a wrong or heavy file without sending it', async () => {
    const send = answer(DEMO_CV);
    const { user } = renderForm();

    await user.upload(fileInput(), pdf('PK, un document Word'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/n'est pas un PDF/);

    const heavy = new Uint8Array(5 * 1024 * 1024 + 1);
    heavy.set(new TextEncoder().encode('%PDF-'));
    await user.upload(fileInput(), pdf(heavy));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/dépasse 5 Mo/));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Choisir mon CV' })).toBeEnabled();
  });

  it('explains a dropped folder like any other wrong file', async () => {
    const folder = pdf();
    vi.spyOn(folder, 'slice').mockReturnValue({
      text: () => Promise.reject(new DOMException('A requested file could not be found')),
    } as unknown as Blob);
    renderForm();
    const dataTransfer = { files: [folder], types: ['Files'] };
    fireEvent.dragOver(panel(), { dataTransfer });
    fireEvent.drop(panel(), { dataTransfer });
    expect(await screen.findByRole('alert')).toHaveTextContent(/n'est pas un PDF/);
  });

  it('can be cancelled, and keeps the focus on its button', async () => {
    const send = vi.spyOn(api, 'postForm').mockReturnValue(new Promise(() => {}));
    const { user } = renderForm();
    await user.upload(fileInput(), pdf());

    await user.click(await screen.findByRole('button', { name: 'Annuler' }));

    expect(send.mock.calls[0]![2]?.signal?.aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Choisir mon CV' })).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('retries the same file after a failure', async () => {
    const send = vi
      .spyOn(api, 'postForm')
      .mockRejectedValueOnce(new ApiError(503, 'AI_PROVIDER_ERROR', "Le service d'IA a échoué."))
      .mockResolvedValueOnce(DEMO_CV);
    const { user } = renderForm();
    await user.upload(fileInput(), pdf());

    expect(await screen.findByRole('alert')).toHaveTextContent("Le service d'IA a échoué.");
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText(/ajoutées/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('says when the CV brings nothing new, or is not a CV', async () => {
    const nothing: ProfileDraft = {
      target_role: null,
      experience_level: null,
      location: null,
      skills: [],
      experiences: [],
      education: [],
      summary: null,
      current_job: null,
    };
    const send = answer({ ...nothing, skills: ['Rust'] });
    const { user } = renderForm({ skills: ['Rust'] });
    await user.upload(fileInput(), pdf());
    expect(await screen.findByText(/Rien à ajouter/)).toBeInTheDocument();

    send.mockResolvedValue(nothing);
    await user.upload(fileInput(), pdf());
    expect(await screen.findByRole('alert')).toHaveTextContent(/ne ressemble pas à un CV/);
  });

  it('leads to the Gemini key when it is missing or refused', async () => {
    vi.spyOn(api, 'postForm').mockRejectedValue(
      new ApiError(400, 'AI_KEY_INVALID', 'Google a refusé cette clé.'),
    );
    const refused = renderForm();
    await refused.user.upload(fileInput(), pdf());
    await refused.user.click(await screen.findByRole('button', { name: 'Vérifier ma clé Gemini' }));
    expect(refused.onOpenKey).toHaveBeenCalledTimes(1);
    refused.unmount();

    resetDb({ settings: { mockMode: false } });
    await loginAsDemo();
    const { user, onOpenKey } = renderForm();
    await user.click(await screen.findByRole('button', { name: 'Ajouter ma clé Gemini' }));
    expect(onOpenKey).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Choisir mon CV' })).not.toBeInTheDocument();
  });
});
