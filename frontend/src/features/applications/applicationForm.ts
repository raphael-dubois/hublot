/**
 * Modèle du formulaire de candidature : schéma zod, valeurs initiales et
 * conversion vers les corps de `POST` et `PATCH /api/applications`.
 */
import { z } from 'zod';
import type {
  Application,
  ApplicationCreate,
  ApplicationSource,
  ApplicationStatus,
  ContractType,
  RemotePolicy,
} from '../../api/types';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CONTRACT_TYPES,
  REMOTE_POLICIES,
} from '../../lib/enums';
import { addDaysValue, todayValue } from '../../lib/dates';

const optionalDate = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Date invalide.');

export const applicationSchema = z.object({
  company: z
    .string()
    .trim()
    .min(1, "Indiquez le nom de l'entreprise.")
    .max(200, '200 caractères au maximum.'),
  job_title: z
    .string()
    .trim()
    .min(1, "Indiquez l'intitulé du poste.")
    .max(200, '200 caractères au maximum.'),
  status: z.enum(APPLICATION_STATUSES as [ApplicationStatus, ...ApplicationStatus[]]),
  contract_type: z.union([
    z.enum(CONTRACT_TYPES as [ContractType, ...ContractType[]]),
    z.literal(''),
  ]),
  source: z.union([
    z.enum(APPLICATION_SOURCES as [ApplicationSource, ...ApplicationSource[]]),
    z.literal(''),
  ]),
  location: z.string().trim().max(120, '120 caractères au maximum.'),
  remote_policy: z.union([
    z.enum(REMOTE_POLICIES as [RemotePolicy, ...RemotePolicy[]]),
    z.literal(''),
  ]),
  salary: z.string().trim().max(60, '60 caractères au maximum.'),
  applied_at: optionalDate,
  follow_up_at: optionalDate,
  offer_url: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^https?:\/\/\S+\.\S+/.test(v),
      'Adresse web invalide (elle doit commencer par https://).',
    ),
  offer_text: z.string().max(20000, '20 000 caractères au maximum.'),
  notes: z.string().max(5000, '5 000 caractères au maximum.'),
});

export type ApplicationFormValues = z.infer<typeof applicationSchema>;

export const APPLICATION_FIELDS = Object.keys(
  applicationSchema.shape,
) as (keyof ApplicationFormValues)[];

export function toFormValues(application?: Application | null): ApplicationFormValues {
  return {
    company: application?.company ?? '',
    job_title: application?.job_title ?? '',
    status: application?.status ?? 'wishlist',
    contract_type: application?.contract_type ?? '',
    source: application?.source ?? '',
    location: application?.location ?? '',
    remote_policy: application?.remote_policy ?? '',
    salary: application?.salary ?? '',
    applied_at: application?.applied_at ?? '',
    follow_up_at: application?.follow_up_at ?? '',
    offer_url: application?.offer_url ?? '',
    offer_text: application?.offer_text ?? '',
    notes: application?.notes ?? '',
  };
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** Corps complet (création ou modification) : les champs vides valent `null`. */
export function toApplicationBody(values: ApplicationFormValues): ApplicationCreate {
  return {
    company: values.company.trim(),
    job_title: values.job_title.trim(),
    status: values.status,
    contract_type: values.contract_type === '' ? null : values.contract_type,
    source: values.source === '' ? null : values.source,
    location: orNull(values.location),
    remote_policy: values.remote_policy === '' ? null : values.remote_policy,
    salary: orNull(values.salary),
    applied_at: orNull(values.applied_at),
    follow_up_at: orNull(values.follow_up_at),
    offer_url: orNull(values.offer_url),
    offer_text: orNull(values.offer_text),
    notes: orNull(values.notes),
  };
}

/**
 * Passer une candidature à « Envoyée » renseigne la date de candidature et
 * programme une relance une semaine plus tard, si elles sont encore vides.
 */
export function statusSideEffects(
  application: Pick<Application, 'applied_at' | 'follow_up_at'>,
  status: ApplicationStatus,
  today: string = todayValue(),
): Partial<Pick<Application, 'applied_at' | 'follow_up_at'>> {
  if (status !== 'applied') return {};
  return {
    ...(application.applied_at ? {} : { applied_at: today }),
    ...(application.follow_up_at ? {} : { follow_up_at: addDaysValue(today, 7) }),
  };
}
