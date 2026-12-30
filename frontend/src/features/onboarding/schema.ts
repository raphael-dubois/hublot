/**
 * Modèle du formulaire d'onboarding : schéma zod, conversion vers le corps de
 * `PUT /api/profile` et liste des champs validés à chaque étape.
 */
import { z } from 'zod';
import type {
  ContractType,
  CurrentJob,
  Education,
  Experience,
  ExperienceLevel,
  Language,
  Profile,
  ProfileInput,
  Situation,
  User,
} from '../../api/types';
import { CONTRACT_TYPES, EXPERIENCE_LEVELS, LANGUAGES, SITUATIONS } from '../../lib/enums';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthMessage = 'Mois attendu au format AAAA-MM.';

/**
 * Limites du profil, identiques à celles de l'API (contrat, objet `Profile`) :
 * un profil accepté ici n'est jamais refusé par le serveur, et un CV lu par
 * l'API est toujours accepté ici.
 */
export const PROFILE_LIMITS = {
  /** Intitulé, entreprise, diplôme, établissement, poste visé, lieu. */
  shortText: 200,
  /** Présentation, et description d'une expérience. */
  longText: 5000,
  /** Compétences, expériences ou formations au maximum. */
  maxItems: 50,
  /** Caractères par compétence. */
  skillLength: 80,
  yearMin: 1950,
  yearMax: 2100,
} as const;
const shortTextMessage = `${PROFILE_LIMITS.shortText} caractères au maximum.`;
const shortText = () => z.string().trim().max(PROFILE_LIMITS.shortText, shortTextMessage);
const longText = () =>
  z.string().trim().max(PROFILE_LIMITS.longText, '5 000 caractères au maximum.');

const experienceSchema = z
  .object({
    title: shortText().min(1, "Indiquez l'intitulé du poste."),
    company: shortText(),
    start_date: z.union([z.literal(''), z.string().regex(MONTH, monthMessage)]),
    ongoing: z.boolean(),
    end_date: z.string(),
    description: longText(),
  })
  .superRefine((value, ctx) => {
    // Pour l'API, un poste sans mois de fin est en cours.
    if (!value.ongoing && !MONTH.test(value.end_date)) {
      ctx.addIssue({
        code: 'custom',
        path: ['end_date'],
        message: 'Indiquez le mois de fin, ou cochez « En cours ».',
      });
    }
  });

const optionalYear = () =>
  z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, 'Année sur quatre chiffres.')
    .refine(
      (year) =>
        year === '' ||
        (Number(year) >= PROFILE_LIMITS.yearMin && Number(year) <= PROFILE_LIMITS.yearMax),
      `Année entre ${PROFILE_LIMITS.yearMin} et ${PROFILE_LIMITS.yearMax}.`,
    );

const educationSchema = z
  .object({
    degree: shortText().min(1, 'Indiquez le diplôme.'),
    school: shortText(),
    start_year: optionalYear(),
    year: optionalYear(),
  })
  .superRefine((value, ctx) => {
    if (value.start_year && value.year && Number(value.start_year) > Number(value.year)) {
      ctx.addIssue({
        code: 'custom',
        path: ['year'],
        message: "L'année de fin ne peut pas précéder l'année de début.",
      });
    }
  });

export const onboardingSchema = z
  .object({
    display_name: z
      .string()
      .trim()
      .min(1, 'Indiquez votre prénom et votre nom.')
      .max(80, '80 caractères au maximum.'),
    situation: z.enum(SITUATIONS as [Situation, ...Situation[]]),
    contract_types: z.array(z.enum(CONTRACT_TYPES as [ContractType, ...ContractType[]])),
    target_role: shortText(),
    experience_level: z.union([
      z.enum(EXPERIENCE_LEVELS as [ExperienceLevel, ...ExperienceLevel[]]),
      z.literal(''),
    ]),
    location: shortText(),
    interview_language: z.enum(LANGUAGES as [Language, ...Language[]]),
    current_job: z.object({
      title: shortText(),
      company: shortText(),
      since: z.string(),
    }),
    experiences: z.array(experienceSchema),
    education: z.array(educationSchema),
    skills: z.array(z.string()),
    summary: longText(),
  })
  .superRefine((value, ctx) => {
    if (value.situation !== 'employed') return;
    if (!value.current_job.title)
      ctx.addIssue({
        code: 'custom',
        path: ['current_job', 'title'],
        message: 'Indiquez votre poste actuel.',
      });
    if (value.current_job.since && !MONTH.test(value.current_job.since))
      ctx.addIssue({ code: 'custom', path: ['current_job', 'since'], message: monthMessage });
  });

export type OnboardingValues = z.infer<typeof onboardingSchema>;

export type StepId = 'welcome' | 'cap' | 'background' | 'ai' | 'summary';

/**
 * La clé Gemini vient tôt : elle permet de lire le CV, qui remplit ensuite le
 * parcours et le cap.
 */
export const STEPS: { id: StepId; label: string }[] = [
  { id: 'welcome', label: 'Bienvenue' },
  { id: 'ai', label: 'Votre IA' },
  { id: 'background', label: 'Parcours' },
  { id: 'cap', label: 'Cap' },
  { id: 'summary', label: 'Récapitulatif' },
];

/** Champs validés avant de quitter chaque étape. */
export const STEP_FIELDS: Record<StepId, readonly string[]> = {
  welcome: ['display_name', 'situation'],
  cap: [
    'contract_types',
    'target_role',
    'experience_level',
    'location',
    'interview_language',
    'current_job',
  ],
  background: ['experiences', 'education', 'skills', 'summary'],
  ai: [],
  summary: [],
};

/** Étape à laquelle appartient un champ (pour y revenir sur une erreur serveur). */
export function stepOfField(field: string): StepId {
  const root = field.split('.')[0] ?? field;
  const found = (Object.entries(STEP_FIELDS) as [StepId, readonly string[]][]).find(([, fields]) =>
    fields.includes(root),
  );
  return found?.[0] ?? 'welcome';
}

// Seuls les intitulés et les diplômes sont garantis par l'API : tout le reste
// peut valoir `null` et devient un champ vide.

export function toExperienceFields(e: Experience): OnboardingValues['experiences'][number] {
  return {
    title: e.title,
    company: e.company ?? '',
    start_date: e.start_date ?? '',
    ongoing: e.end_date === null,
    end_date: e.end_date ?? '',
    description: e.description ?? '',
  };
}

export function toEducationFields(e: Education): OnboardingValues['education'][number] {
  return {
    degree: e.degree,
    school: e.school ?? '',
    start_year: String(e.start_year ?? ''),
    year: String(e.year ?? ''),
  };
}

export function toJobFields(job: CurrentJob | null | undefined): OnboardingValues['current_job'] {
  return { title: job?.title ?? '', company: job?.company ?? '', since: job?.since ?? '' };
}

/** Valeurs initiales à partir du profil existant et du compte. */
export function toFormValues(profile: Profile | undefined, user: User): OnboardingValues {
  return {
    display_name: user.display_name,
    situation: profile?.situation ?? 'job_seeking',
    contract_types: profile?.contract_types ?? [],
    target_role: profile?.target_role ?? '',
    experience_level: profile?.experience_level ?? '',
    location: profile?.location ?? '',
    interview_language: profile?.interview_language ?? 'fr',
    current_job: toJobFields(profile?.current_job),
    experiences: (profile?.experiences ?? []).map(toExperienceFields),
    education: (profile?.education ?? []).map(toEducationFields),
    skills: profile?.skills ?? [],
    summary: profile?.summary ?? '',
  };
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** Corps de `PUT /api/profile` (remplacement complet, sans `updated_at`). */
export function toProfileInput(values: OnboardingValues): ProfileInput {
  return {
    situation: values.situation,
    contract_types: values.contract_types,
    target_role: orNull(values.target_role),
    experience_level: values.experience_level === '' ? null : values.experience_level,
    location: orNull(values.location),
    skills: values.skills,
    experiences: values.experiences.map((e) => ({
      title: e.title.trim(),
      company: orNull(e.company),
      start_date: orNull(e.start_date),
      end_date: e.ongoing ? null : e.end_date,
      description: orNull(e.description),
    })),
    education: values.education.map((e) => ({
      degree: e.degree.trim(),
      school: orNull(e.school),
      start_year: e.start_year ? Number(e.start_year) : null,
      year: e.year ? Number(e.year) : null,
    })),
    summary: orNull(values.summary),
    current_job:
      values.situation === 'employed'
        ? {
            title: values.current_job.title.trim(),
            company: orNull(values.current_job.company),
            since: orNull(values.current_job.since),
          }
        : null,
    interview_language: values.interview_language,
  };
}
