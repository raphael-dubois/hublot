/**
 * Panneau latéral de création ou de modification d'une candidature.
 * Les erreurs de validation du serveur s'affichent sous les champs.
 *
 * À la création, la première chose proposée est de coller l'annonce, si l'IA
 * peut la lire. Sans clé Gemini, le formulaire se remplit à la main.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useAiSettings } from '../../api/ai';
import { useCreateApplication, useUpdateApplication } from '../../api/applications';
import type { Application } from '../../api/types';
import { AiKeyStatus } from '../../components/AiKeyStatus';
import { Button } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { Field, FormAlert, Select, TextArea, TextInput } from '../../design/components/Field';
import { LoadingState } from '../../design/components/States';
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
  sourceFromUrl,
  statusSideEffects,
  toApplicationBody,
  toAutoValues,
  toFormValues,
} from './applicationForm';
import styles from './Applications.module.css';
import { OfferReader } from './OfferReader';
import { SimilarApplications } from './SimilarApplications';
import { useAutoFill } from './useAutoFill';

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
  const ai = useAiSettings();
  // Les réglages de l'IA décident de la disposition. Déjà connus en général, ils
  // arrivent après la page quand son adresse est ouverte directement : on les
  // attend, plutôt que de déplacer les champs sous les yeux de la personne.
  const ready = Boolean(application) || !ai.isPending || ai.failureCount > 0;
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
      {open && !ready && <LoadingState />}
      {open && ready && (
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
  const { data: ai } = useAiSettings();
  const canReadOffer = !application && Boolean(ai?.has_own_key || ai?.mock_mode);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ApplicationFormValues>({
    resolver: zodResolver(applicationSchema),
    defaultValues: toFormValues(application),
  });
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    control,
    formState: { errors },
  } = form;
  const { fill, isFilled } = useAutoFill(form);
  const [company, jobTitle, offerUrl, offerText] = useWatch({
    control,
    name: ['company', 'job_title', 'offer_url', 'offer_text'],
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

  const urlField = register('offer_url', {
    onChange: (event: { target: { value: string } }) => {
      fill({ source: sourceFromUrl(event.target.value) });
    },
  });

  /** Un lien collé à la place de l'annonce rejoint son champ, s'il est libre. */
  const moveLink = (url: string): boolean => {
    if (getValues('offer_url') !== '') return false;
    setValue('offer_text', '');
    setValue('offer_url', url);
    fill({ source: sourceFromUrl(url) });
    return true;
  };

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
      {canReadOffer && (
        <OfferReader
          register={register}
          text={offerText}
          error={errors.offer_text?.message}
          automatic={ai?.auto_analysis ?? false}
          onRead={(offer) => fill(toAutoValues(offer))}
          onLink={moveLink}
        />
      )}
      <FormAlert>{formError}</FormAlert>
      <div className={styles.formGrid}>
        <Field
          label="Entreprise"
          required
          filled={isFilled('company')}
          error={errors.company?.message}
        >
          {(c) => <TextInput {...c} {...register('company')} autoComplete="organization" />}
        </Field>
        <Field
          label="Intitulé du poste"
          required
          filled={isFilled('job_title')}
          error={errors.job_title?.message}
        >
          {(c) => <TextInput {...c} {...register('job_title')} />}
        </Field>
        {!application && (
          <SimilarApplications
            company={company}
            jobTitle={jobTitle}
            offerUrl={offerUrl}
            saved={create.isPending || create.isSuccess}
          />
        )}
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
        <Field
          label="Type de contrat"
          filled={isFilled('contract_type')}
          error={errors.contract_type?.message}
        >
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
        <Field label="Lieu" filled={isFilled('location')} error={errors.location?.message}>
          {(c) => <TextInput {...c} {...register('location')} />}
        </Field>
        <Field
          label="Télétravail"
          filled={isFilled('remote_policy')}
          error={errors.remote_policy?.message}
        >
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
        <Field
          label="Salaire"
          hint="Par exemple : 38-42 k€."
          filled={isFilled('salary')}
          error={errors.salary?.message}
        >
          {(c) => <TextInput {...c} {...register('salary')} />}
        </Field>
        <Field label="Source" filled={isFilled('source')} error={errors.source?.message}>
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
          <TextInput {...c} {...urlField} type="url" placeholder="https://" inputMode="url" />
        )}
      </Field>
      {!canReadOffer && (
        <div className={styles.offerField}>
          <Field
            label="Texte de l'offre"
            hint="Hublot AI s'en sert pour mesurer votre compatibilité."
            error={errors.offer_text?.message}
          >
            {(c) => <TextArea {...c} {...register('offer_text')} rows={6} />}
          </Field>
          <AiKeyStatus />
        </div>
      )}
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
