/**
 * Section « Profil » des paramètres : situation, cap et parcours, avec les
 * mêmes champs que l'onboarding. Enregistrement par `PUT /api/profile`.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { isApiError } from '../../api/client';
import { useSaveProfile } from '../../api/profile';
import type { Profile, Situation, User } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ChoiceCards } from '../../design/components/Choices';
import { FormAlert } from '../../design/components/Field';
import { useToast } from '../../design/components/toastContext';
import { SITUATIONS } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { situationDescriptions, situationLabels } from '../../lib/labels';
import { CvImport } from '../onboarding/CvImport';
import {
  onboardingSchema,
  type OnboardingValues,
  toFormValues,
  toProfileInput,
} from '../onboarding/schema';
import { placeProfileErrors, profileErrorSummary } from '../onboarding/serverErrors';
import { BackgroundStep } from '../onboarding/steps/BackgroundStep';
import { CapStep } from '../onboarding/steps/CapStep';
import styles from './Settings.module.css';

interface ProfileSectionProps {
  profile: Profile;
  user: User;
  /** Mène à la section Hublot AI, où s'ajoute la clé Gemini. */
  onOpenKey: () => void;
}

export function ProfileSection({ profile, user, onOpenKey }: ProfileSectionProps) {
  const save = useSaveProfile();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const methods = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: toFormValues(profile, user),
  });

  const onSubmit = methods.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = await save.mutateAsync(toProfileInput(values));
      methods.reset(toFormValues(saved, user));
      toast.success('Profil enregistré.');
    } catch (error) {
      if (isApiError(error, 'VALIDATION_ERROR') && error.details) {
        const { leftovers } = placeProfileErrors(error.details, methods.setError);
        setFormError(profileErrorSummary('Certaines informations sont à corriger.', leftovers));
        return;
      }
      setFormError(errorMessage(error));
    }
  });

  return (
    <FormProvider {...methods}>
      <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Profil">
        <CvImport onOpenKey={onOpenKey} />
        <FormAlert>{formError}</FormAlert>
        <Controller
          control={methods.control}
          name="situation"
          render={({ field }) => (
            <ChoiceCards<Situation>
              legend="Votre situation"
              name="settings-situation"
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
        <CapStep />
        <BackgroundStep />
        <div className={styles.actions}>
          <Button type="submit" loading={save.isPending}>
            Enregistrer le profil
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}
