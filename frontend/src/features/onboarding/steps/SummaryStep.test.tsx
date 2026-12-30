/**
 * Récapitulatif d'un parcours incomplet, comme un CV en donne souvent : ni
 * entreprise, ni établissement, ni date.
 */
import { screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../../api/client';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import type { OnboardingValues } from '../schema';
import { SummaryStep } from './SummaryStep';

const untold = { start_date: '', ongoing: true, end_date: '', description: '' };
const values: OnboardingValues = {
  display_name: 'Alex Martin',
  situation: 'employed',
  contract_types: [],
  target_role: '',
  experience_level: '',
  location: '',
  interview_language: 'fr',
  current_job: { title: 'Fleuriste', company: '', since: '2024-05' },
  experiences: [
    { title: 'Bénévole', company: '', ...untold },
    { title: 'Vendeuse', company: 'Nordlys', ...untold },
  ],
  education: [
    { degree: 'Licence', school: '', start_year: '2025', year: '' },
    { degree: 'BTS', school: 'Lycée Rosa Parks', start_year: '2018', year: '2020' },
    { degree: 'Bac', school: '', start_year: '', year: '2018' },
    { degree: 'Permis B', school: '', start_year: '', year: '' },
  ],
  skills: [],
  summary: '',
};

function Summary() {
  const form = useForm<OnboardingValues>({ defaultValues: values });
  return (
    <FormProvider {...form}>
      <SummaryStep onEdit={() => {}} />
    </FormProvider>
  );
}

beforeEach(async () => {
  await loginAsDemo();
});

describe('SummaryStep', () => {
  it('invites every new account to find out about the service that finds offers', async () => {
    const invitation = () => screen.findByRole('link', { name: /^Me renseigner sur freehire/ });
    const { unmount } = renderWithProviders(<Summary />);
    expect(await invitation()).toHaveAttribute('href', 'https://freehire.me');
    expect(screen.getByText(/Hublot les cherche pour vous/)).toBeInTheDocument();
    unmount();

    // Un compte suivant n'a pas la recherche : il sait quoi faire à la place.
    await api.post('/auth/register', {
      email: 'sam@example.com',
      password: 'un-mot-de-passe',
      display_name: 'Sam',
    });
    renderWithProviders(<Summary />);
    expect(await invitation()).toBeInTheDocument();
    expect(screen.getByText(/Collez-la dans Hublot/)).toBeInTheDocument();
  });

  it('leaves out what is not known', () => {
    renderWithProviders(<Summary />);
    expect(screen.getByText('Fleuriste, depuis mai 2024')).toBeInTheDocument();
    expect(screen.getByText('Bénévole ; Vendeuse chez Nordlys')).toBeInTheDocument();
    expect(screen.getByText(/ ; Permis B$/)).toBeInTheDocument();
  });

  it('says how long the studies lasted, when it is known', () => {
    renderWithProviders(<Summary />);
    expect(
      screen.getByText(
        'Licence, depuis 2025 ; BTS, Lycée Rosa Parks, 2018 à 2020 ; Bac, 2018 ; Permis B',
      ),
    ).toBeInTheDocument();
  });
});
