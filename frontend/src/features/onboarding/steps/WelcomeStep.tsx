/**
 * Étape « Bienvenue » : prénom et nom, puis situation professionnelle.
 */
import { Controller, useFormContext } from 'react-hook-form';
import type { Situation } from '../../../api/types';
import { ChoiceCards } from '../../../design/components/Choices';
import { Field, TextInput } from '../../../design/components/Field';
import { SITUATIONS } from '../../../lib/enums';
import { situationDescriptions, situationLabels } from '../../../lib/labels';
import type { OnboardingValues } from '../schema';
import styles from '../Onboarding.module.css';

export function WelcomeStep() {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext<OnboardingValues>();

  return (
    <div className={styles.stack}>
      <Field
        label="Prénom et nom"
        hint="Hublot vous appellera par votre prénom."
        error={errors.display_name?.message}
      >
        {(c) => <TextInput {...c} {...register('display_name')} autoComplete="name" />}
      </Field>
      <Controller
        control={control}
        name="situation"
        render={({ field }) => (
          <ChoiceCards<Situation>
            legend="Où en êtes-vous aujourd'hui ?"
            name="situation"
            value={field.value}
            onChange={field.onChange}
            options={SITUATIONS.map((s) => ({
              value: s,
              label: situationLabels[s],
              description: situationDescriptions[s],
            }))}
          />
        )}
      />
    </div>
  );
}
