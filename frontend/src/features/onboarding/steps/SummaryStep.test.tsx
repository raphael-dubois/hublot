/**
 * Récapitulatif d'un parcours incomplet, comme un CV en donne souvent : ni
 * entreprise, ni établissement, ni date.
 */
import { screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it } from 'vitest';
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
    { degree: 'Bac', school: '', year: '' },
    { degree: 'BTS', school: 'Lycée Rosa Parks', year: '2020' },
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
  it('leaves out what is not known', () => {
    renderWithProviders(<Summary />);
    expect(screen.getByText('Fleuriste, depuis mai 2024')).toBeInTheDocument();
    expect(screen.getByText('Bénévole ; Vendeuse chez Nordlys')).toBeInTheDocument();
    expect(screen.getByText('Bac ; BTS, Lycée Rosa Parks')).toBeInTheDocument();
  });
});
