/**
 * Étape « Cap » : contrats recherchés, poste visé, niveau, lieu, langue des
 * entretiens et, pour une personne en poste, l'emploi actuel.
 */
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import type { ContractType, Language } from '../../../api/types';
import { ChipGroup, ChoiceCards } from '../../../design/components/Choices';
import { Field, Select, TextInput } from '../../../design/components/Field';
import { CONTRACT_TYPES, EXPERIENCE_LEVELS } from '../../../lib/enums';
import { contractTypeLabels, experienceLevelLabels } from '../../../lib/labels';
import type { OnboardingValues } from '../schema';
import styles from '../Onboarding.module.css';

export function CapStep() {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext<OnboardingValues>();
  const situation = useWatch({ control, name: 'situation' });

  return (
    <div className={styles.stack}>
      {situation === 'employed' && (
        <fieldset className={styles.group}>
          <legend className={styles.groupTitle}>Votre poste actuel</legend>
          <div className={styles.grid2}>
            <Field label="Intitulé" error={errors.current_job?.title?.message}>
              {(c) => (
                <TextInput
                  {...c}
                  {...register('current_job.title')}
                  autoComplete="organization-title"
                />
              )}
            </Field>
            <Field label="Entreprise" optional error={errors.current_job?.company?.message}>
              {(c) => (
                <TextInput
                  {...c}
                  {...register('current_job.company')}
                  autoComplete="organization"
                />
              )}
            </Field>
            <Field
              label="Depuis"
              optional
              hint="Mois et année (AAAA-MM)."
              error={errors.current_job?.since?.message}
            >
              {(c) => (
                <TextInput
                  {...c}
                  {...register('current_job.since')}
                  type="month"
                  placeholder="2025-03"
                />
              )}
            </Field>
          </div>
        </fieldset>
      )}

      <Controller
        control={control}
        name="contract_types"
        render={({ field }) => (
          <ChipGroup<ContractType>
            legend={
              situation === 'employed'
                ? 'Contrats qui vous intéresseraient ensuite'
                : 'Types de contrat recherchés'
            }
            hint="Plusieurs choix possibles."
            values={field.value}
            onChange={field.onChange}
            options={CONTRACT_TYPES.map((c) => ({ value: c, label: contractTypeLabels[c] }))}
          />
        )}
      />

      <div className={styles.grid2}>
        <Field label="Poste visé" optional error={errors.target_role?.message}>
          {(c) => (
            <TextInput
              {...c}
              {...register('target_role')}
              placeholder="Développeur backend, chargée de communication…"
            />
          )}
        </Field>
        <Field label="Niveau d'expérience" optional error={errors.experience_level?.message}>
          {(c) => (
            <Select {...c} {...register('experience_level')}>
              <option value="">Choisir un niveau</option>
              {EXPERIENCE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {experienceLevelLabels[level]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Localisation" optional error={errors.location?.message}>
          {(c) => (
            <TextInput
              {...c}
              {...register('location')}
              placeholder="Lyon, télétravail…"
              autoComplete="address-level2"
            />
          )}
        </Field>
      </div>

      <Controller
        control={control}
        name="interview_language"
        render={({ field }) => (
          <ChoiceCards<Language>
            legend="Langue de vos entretiens d'entraînement"
            name="interview_language"
            value={field.value}
            onChange={field.onChange}
            options={[
              { value: 'fr', label: 'Français' },
              {
                value: 'en',
                label: 'Anglais',
                description: "Pour préparer un poste à l'international.",
              },
            ]}
          />
        )}
      />
    </div>
  );
}
