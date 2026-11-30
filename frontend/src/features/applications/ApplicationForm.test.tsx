/**
 * Tests du formulaire de candidature : validation côté client, envoi du
 * corps attendu par le contrat, et erreurs du serveur affichées sous les champs.
 */
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ApplicationForm } from './ApplicationFormDrawer';

beforeEach(async () => {
  await loginAsDemo();
});

describe('ApplicationForm', () => {
  it('requires the company and the job title', async () => {
    const onSaved = vi.fn();
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={onSaved} />);

    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));

    expect(await screen.findByText("Indiquez le nom de l'entreprise.")).toBeInTheDocument();
    expect(screen.getByText("Indiquez l'intitulé du poste.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Entreprise/)).toHaveAttribute('aria-invalid', 'true');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('creates the application with null for empty optional fields', async () => {
    const onSaved = vi.fn();
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={onSaved} />);

    await user.type(screen.getByLabelText(/Entreprise/), 'Atelier Marin');
    await user.type(screen.getByLabelText(/Intitulé du poste/), 'Développeuse API');
    await user.selectOptions(screen.getByLabelText('Type de contrat'), 'cdi');
    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const created = db().applications.find((a) => a.company === 'Atelier Marin');
    expect(created).toMatchObject({
      job_title: 'Développeuse API',
      contract_type: 'cdi',
      status: 'wishlist',
      location: null,
      offer_url: null,
    });
  });

  it('fills the dates when the status becomes "applied"', async () => {
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={vi.fn()} />);

    await user.selectOptions(screen.getByLabelText('Statut'), 'applied');

    expect(screen.getByLabelText<HTMLInputElement>('Date de candidature').value).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    expect(screen.getByLabelText<HTMLInputElement>('Date de relance').value).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
  });

  it('shows server validation details under the matching field', async () => {
    server.use(
      http.post('/api/applications', () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Certains champs sont invalides.',
              details: { offer_url: 'Adresse web inaccessible.' },
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user } = renderWithProviders(<ApplicationForm onCancel={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/Entreprise/), 'Phare');
    await user.type(screen.getByLabelText(/Intitulé du poste/), 'Ingénieur');
    await user.click(screen.getByRole('button', { name: 'Ajouter la candidature' }));

    expect(await screen.findByText('Adresse web inaccessible.')).toBeInTheDocument();
    expect(screen.getByLabelText("Lien de l'offre")).toHaveAttribute('aria-invalid', 'true');
  });
});
