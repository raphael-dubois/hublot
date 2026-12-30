/**
 * Déclaration ou modification d'un entretien réel : tour, questions posées,
 * ressenti, issue. L'IA s'en sert pour adapter les simulations (tour visé).
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useApplicationOptions } from '../../api/applications';
import {
  useCreateRealInterview,
  useDeleteRealInterview,
  useUpdateRealInterview,
} from '../../api/interviews';
import type { RealInterview } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ChoiceCards } from '../../design/components/Choices';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Drawer } from '../../design/components/Drawer';
import { Field, FormAlert, Select, TextArea, TextInput } from '../../design/components/Field';
import { useToast } from '../../design/components/toastContext';
import { todayValue } from '../../lib/dates';
import { REAL_INTERVIEW_KINDS, REAL_INTERVIEW_OUTCOMES } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { applyServerErrors } from '../../lib/forms';
import { realInterviewKindLabels, realInterviewOutcomeLabels } from '../../lib/labels';
import styles from './Interviews.module.css';
import {
  FEELING_LABELS,
  REAL_INTERVIEW_FIELDS,
  realInterviewSchema,
  type RealInterviewFormValues,
  toRealInterviewBody,
  toRealInterviewValues,
} from './realInterviewForm';

interface RealInterviewDrawerProps {
  open: boolean;
  onClose: () => void;
  interview?: RealInterview | null;
  applicationId?: string | null;
}

export function RealInterviewDrawer({
  open,
  onClose,
  interview,
  applicationId,
}: RealInterviewDrawerProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={interview ? "Modifier l'entretien" : 'Déclarer un entretien'}
      description="Notez-le à chaud : Hublot AI adaptera vos prochaines simulations au tour suivant."
    >
      {open && (
        <RealInterviewForm
          key={interview?.id ?? 'new'}
          interview={interview}
          applicationId={applicationId}
          onDone={onClose}
        />
      )}
    </Drawer>
  );
}

interface RealInterviewFormProps {
  interview?: RealInterview | null;
  applicationId?: string | null;
  onDone: () => void;
}

function RealInterviewForm({ interview, applicationId, onDone }: RealInterviewFormProps) {
  const applications = useApplicationOptions(interview?.application_id ?? applicationId);
  const create = useCreateRealInterview();
  const update = useUpdateRealInterview();
  const remove = useDeleteRealInterview();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RealInterviewFormValues>({
    resolver: zodResolver(realInterviewSchema),
    defaultValues: toRealInterviewValues(interview, { applicationId, date: todayValue() }),
  });
  const linked = useWatch({ control, name: 'application_id' });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const body = toRealInterviewBody(values);
      if (interview) await update.mutateAsync({ id: interview.id, patch: body });
      else await create.mutateAsync(body);
      toast.success(interview ? 'Entretien enregistré.' : 'Entretien déclaré.');
      onDone();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, REAL_INTERVIEW_FIELDS));
    }
  });

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Entretien réel">
      <FormAlert>{formError}</FormAlert>
      <div className={styles.formGrid}>
        <Field label="Candidature liée" error={errors.application_id?.message}>
          {(c) => (
            <Select {...c} {...register('application_id')}>
              <option value="">Aucune</option>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.company}, {a.job_title}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Entreprise"
          required={!linked}
          hint={linked ? 'Reprise de la candidature si vous la laissez vide.' : undefined}
          error={errors.company?.message}
        >
          {(c) => <TextInput {...c} {...register('company')} autoComplete="organization" />}
        </Field>
        <Field label="Date" required error={errors.date?.message}>
          {(c) => <TextInput {...c} {...register('date')} type="date" />}
        </Field>
        <Field label="Tour" error={errors.round_number?.message}>
          {(c) => (
            <TextInput
              {...c}
              {...register('round_number', { valueAsNumber: true })}
              type="number"
              min={1}
              max={20}
            />
          )}
        </Field>
        <Field label="Type d'entretien" error={errors.kind?.message}>
          {(c) => (
            <Select {...c} {...register('kind')}>
              {REAL_INTERVIEW_KINDS.map((k) => (
                <option key={k} value={k}>
                  {realInterviewKindLabels[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Issue" error={errors.outcome?.message}>
          {(c) => (
            <Select {...c} {...register('outcome')}>
              {REAL_INTERVIEW_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {realInterviewOutcomeLabels[o]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field
        label="Questions posées"
        hint="Celles dont vous vous souvenez."
        error={errors.questions_asked?.message}
      >
        {(c) => <TextArea {...c} {...register('questions_asked')} rows={4} />}
      </Field>
      <div className={styles.formGrid}>
        <Field label="Ce qui s'est bien passé" error={errors.went_well?.message}>
          {(c) => <TextArea {...c} {...register('went_well')} rows={3} />}
        </Field>
        <Field label="Ce qui a moins bien marché" error={errors.went_badly?.message}>
          {(c) => <TextArea {...c} {...register('went_badly')} rows={3} />}
        </Field>
      </div>
      <Controller
        control={control}
        name="feeling"
        render={({ field }) => (
          <ChoiceCards<string>
            legend="Votre ressenti"
            name="feeling"
            value={field.value || null}
            onChange={field.onChange}
            columns={3}
            options={Object.entries(FEELING_LABELS).map(([value, label]) => ({
              value,
              label: `${value} : ${label}`,
            }))}
          />
        )}
      />
      <div className={styles.formActions}>
        <Button type="submit" loading={create.isPending || update.isPending}>
          {interview ? 'Enregistrer' : "Déclarer l'entretien"}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        {interview && (
          <Button
            variant="ghost"
            className={styles.deleteButton}
            onClick={() => setConfirmDelete(true)}
          >
            Supprimer
          </Button>
        )}
      </div>
      {interview && (
        <ConfirmDialog
          open={confirmDelete}
          title="Supprimer cet entretien ?"
          confirmLabel="Supprimer l'entretien"
          loading={remove.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() =>
            remove.mutate(interview.id, {
              onSuccess: () => {
                toast.success('Entretien supprimé.');
                setConfirmDelete(false);
                onDone();
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        />
      )}
    </form>
  );
}
