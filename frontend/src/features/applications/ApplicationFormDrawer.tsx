/**
 * Panneau latéral de création ou de modification d'une candidature.
 * Les erreurs de validation du serveur s'affichent sous les champs.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useCreateApplication, useUpdateApplication } from '../../api/applications';
import type { Application } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { Field, FormAlert, Select, TextArea, TextInput } from '../../design/components/Field';
import { useToast } from '../../design/components/toastContext';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CONTRACT_TYPES,
  REMOTE_POLICIES,
} from '../../lib/enums';
import { applyServerErrors } from '../../lib/forms';
import {
  applicationSourceLabels,
  applicationStatusLabels,
  contractTypeLabels,
  remotePolicyLabels,
} from '../../lib/labels';
import {
  APPLICATION_FIELDS,
  applicationSchema,
  type ApplicationFormValues,
  statusSideEffects,
  toApplicationBody,
  toFormValues,
} from './applicationForm';
import styles from './Applications.module.css';

interface ApplicationFormDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Candidature à modifier ; absente pour une création. */
  application?: Application | null;
  onSaved?: (application: Application) => void;
}

export function ApplicationFormDrawer({
  open,
  onClose,
  application,
  onSaved,
}: ApplicationFormDrawerProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={application ? 'Modifier la candidature' : 'Nouvelle candidature'}
      description={
        application
          ? `${application.company}, ${application.job_title}`
          : "Seuls l'entreprise et le poste sont obligatoires."
      }
    >
      {open && (
        <ApplicationForm
          key={application?.id ?? 'new'}
          application={application}
          onCancel={onClose}
          onSaved={(saved) => {
            onSaved?.(saved);
            onClose();
          }}
        />
      )}
    </Drawer>
  );
}

interface ApplicationFormProps {
  application?: Application | null;
  onCancel: () => void;
  onSaved: (application: Application) => void;
}

export function ApplicationForm({ application, onCancel, onSaved }: ApplicationFormProps) {
  const create = useCreateApplication();
  const update = useUpdateApplication();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<ApplicationFormValues>({
    resolver: zodResolver(applicationSchema),
    defaultValues: toFormValues(application),
  });

  const statusField = register('status', {
    onChange: (event: { target: { value: ApplicationFormValues['status'] } }) => {
      const extra = statusSideEffects(
        {
          applied_at: getValues('applied_at') || null,
          follow_up_at: getValues('follow_up_at') || null,
        },
        event.target.value,
      );
      if (extra.applied_at) setValue('applied_at', extra.applied_at);
      if (extra.follow_up_at) setValue('follow_up_at', extra.follow_up_at);
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = toApplicationBody(values);
    try {
      const saved = application
        ? await update.mutateAsync({ id: application.id, patch: body })
        : await create.mutateAsync(body);
      toast.success(application ? 'Candidature enregistrée.' : 'Candidature ajoutée.');
      onSaved(saved);
    } catch (error) {
      setFormError(applyServerErrors(error, setError, APPLICATION_FIELDS));
    }
  });

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Candidature">
      <FormAlert>{formError}</FormAlert>
      <div className={styles.formGrid}>
        <Field label="Entreprise" required error={errors.company?.message}>
          {(c) => <TextInput {...c} {...register('company')} autoComplete="organization" />}
        </Field>
        <Field label="Intitulé du poste" required error={errors.job_title?.message}>
          {(c) => <TextInput {...c} {...register('job_title')} />}
        </Field>
        <Field label="Statut" error={errors.status?.message}>
          {(c) => (
            <Select {...c} {...statusField}>
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {applicationStatusLabels[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Type de contrat" error={errors.contract_type?.message}>
          {(c) => (
            <Select {...c} {...register('contract_type')}>
              <option value="">Non précisé</option>
              {CONTRACT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {contractTypeLabels[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Lieu" error={errors.location?.message}>
          {(c) => <TextInput {...c} {...register('location')} />}
        </Field>
        <Field label="Télétravail" error={errors.remote_policy?.message}>
          {(c) => (
            <Select {...c} {...register('remote_policy')}>
              <option value="">Non précisé</option>
              {REMOTE_POLICIES.map((r) => (
                <option key={r} value={r}>
                  {remotePolicyLabels[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Salaire" hint="Par exemple : 38-42 k€." error={errors.salary?.message}>
          {(c) => <TextInput {...c} {...register('salary')} />}
        </Field>
        <Field label="Source" error={errors.source?.message}>
          {(c) => (
            <Select {...c} {...register('source')}>
              <option value="">Non précisée</option>
              {APPLICATION_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {applicationSourceLabels[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Date de candidature" error={errors.applied_at?.message}>
          {(c) => <TextInput {...c} {...register('applied_at')} type="date" />}
        </Field>
        <Field
          label="Date de relance"
          hint="Elle apparaîtra dans vos relances à faire."
          error={errors.follow_up_at?.message}
        >
          {(c) => <TextInput {...c} {...register('follow_up_at')} type="date" />}
        </Field>
      </div>
      <Field label="Lien de l'offre" error={errors.offer_url?.message}>
        {(c) => (
          <TextInput
            {...c}
            {...register('offer_url')}
            type="url"
            placeholder="https://"
            inputMode="url"
          />
        )}
      </Field>
      <Field
        label="Texte de l'offre"
        hint="Collez l'annonce : l'IA s'en servira pour analyser votre compatibilité."
        error={errors.offer_text?.message}
      >
        {(c) => <TextArea {...c} {...register('offer_text')} rows={6} />}
      </Field>
      <Field label="Notes" error={errors.notes?.message}>
        {(c) => <TextArea {...c} {...register('notes')} rows={3} />}
      </Field>
      <div className={styles.formActions}>
        <Button type="submit" loading={create.isPending || update.isPending}>
          {application ? 'Enregistrer' : 'Ajouter la candidature'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
