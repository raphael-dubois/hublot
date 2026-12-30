/**
 * Étape « Parcours » : expériences, formations, compétences et résumé.
 */
import { Controller, useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { Button } from '../../../design/components/Button';
import { Field, TextArea, TextInput } from '../../../design/components/Field';
import { PlusIcon } from '../../../design/components/icons';
import { TagInput } from '../../../design/components/TagInput';
import { type OnboardingValues, PROFILE_LIMITS } from '../schema';
import styles from '../Onboarding.module.css';

export function BackgroundStep() {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext<OnboardingValues>();
  const experiences = useFieldArray({ control, name: 'experiences' });
  const education = useFieldArray({ control, name: 'education' });
  const ongoing = useWatch({ control, name: 'experiences' }).map((e) => e.ongoing);

  return (
    <div className={styles.stack}>
      <section className={styles.group} aria-labelledby="experiences-title">
        <h2 id="experiences-title" className={styles.groupTitle}>
          Expériences
        </h2>
        {experiences.fields.length === 0 && (
          <p className={styles.muted}>Stages, alternances, emplois, missions : tout compte.</p>
        )}
        {experiences.fields.map((item, i) => (
          <div key={item.id} className={styles.entry}>
            <div className={styles.grid2}>
              <Field label="Intitulé" error={errors.experiences?.[i]?.title?.message}>
                {(c) => <TextInput {...c} {...register(`experiences.${i}.title`)} />}
              </Field>
              <Field label="Entreprise" optional error={errors.experiences?.[i]?.company?.message}>
                {(c) => <TextInput {...c} {...register(`experiences.${i}.company`)} />}
              </Field>
              <Field
                label="Début"
                optional
                hint="AAAA-MM"
                error={errors.experiences?.[i]?.start_date?.message}
              >
                {(c) => (
                  <TextInput
                    {...c}
                    {...register(`experiences.${i}.start_date`)}
                    type="month"
                    placeholder="2025-03"
                  />
                )}
              </Field>
              <Field label="Fin" hint="AAAA-MM" error={errors.experiences?.[i]?.end_date?.message}>
                {(c) => (
                  <TextInput
                    {...c}
                    {...register(`experiences.${i}.end_date`)}
                    type="month"
                    placeholder="2025-08"
                    disabled={ongoing[i]}
                  />
                )}
              </Field>
            </div>
            <label className={styles.checkbox}>
              <input type="checkbox" {...register(`experiences.${i}.ongoing`)} />
              En cours
            </label>
            <Field
              label="Ce que vous y avez fait"
              optional
              error={errors.experiences?.[i]?.description?.message}
            >
              {(c) => <TextArea {...c} {...register(`experiences.${i}.description`)} rows={3} />}
            </Field>
            <Button variant="ghost" size="sm" onClick={() => experiences.remove(i)}>
              Retirer cette expérience
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          size="sm"
          icon={<PlusIcon />}
          disabled={experiences.fields.length >= PROFILE_LIMITS.maxItems}
          onClick={() =>
            experiences.append({
              title: '',
              company: '',
              start_date: '',
              ongoing: false,
              end_date: '',
              description: '',
            })
          }
        >
          Ajouter une expérience
        </Button>
      </section>

      <section className={styles.group} aria-labelledby="education-title">
        <h2 id="education-title" className={styles.groupTitle}>
          Formations
        </h2>
        {education.fields.map((item, i) => (
          <div key={item.id} className={styles.entry}>
            <div className={styles.grid2}>
              <Field label="Diplôme" error={errors.education?.[i]?.degree?.message}>
                {(c) => <TextInput {...c} {...register(`education.${i}.degree`)} />}
              </Field>
              <Field label="Établissement" optional error={errors.education?.[i]?.school?.message}>
                {(c) => <TextInput {...c} {...register(`education.${i}.school`)} />}
              </Field>
              <Field
                label="Année de début"
                optional
                error={errors.education?.[i]?.start_year?.message}
              >
                {(c) => (
                  <TextInput
                    {...c}
                    {...register(`education.${i}.start_year`, { deps: `education.${i}.year` })}
                    inputMode="numeric"
                    placeholder="2024"
                  />
                )}
              </Field>
              <Field
                label="Année de fin"
                optional
                hint="Études en cours : l'année prévue, ou laissez vide."
                error={errors.education?.[i]?.year?.message}
              >
                {(c) => (
                  <TextInput
                    {...c}
                    {...register(`education.${i}.year`)}
                    inputMode="numeric"
                    placeholder="2026"
                  />
                )}
              </Field>
            </div>
            <Button variant="ghost" size="sm" onClick={() => education.remove(i)}>
              Retirer cette formation
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          size="sm"
          icon={<PlusIcon />}
          disabled={education.fields.length >= PROFILE_LIMITS.maxItems}
          onClick={() => education.append({ degree: '', school: '', start_year: '', year: '' })}
        >
          Ajouter une formation
        </Button>
      </section>

      <Controller
        control={control}
        name="skills"
        render={({ field, fieldState }) => (
          <Field
            label="Compétences"
            hint="Appuyez sur Entrée ou tapez une virgule après chaque compétence."
            error={fieldState.error?.message}
          >
            {(c) => (
              <TagInput
                {...c}
                value={field.value}
                onChange={field.onChange}
                maxTags={PROFILE_LIMITS.maxItems}
                maxTagLength={PROFILE_LIMITS.skillLength}
                placeholder="Rust, gestion de projet, anglais…"
              />
            )}
          </Field>
        )}
      />

      <Field
        label="En quelques mots"
        optional
        hint="Ce qui vous anime, ce que vous cherchez."
        error={errors.summary?.message}
      >
        {(c) => <TextArea {...c} {...register('summary')} rows={4} />}
      </Field>
    </div>
  );
}
