/**
 * Modèle du formulaire d'entretien réel : schéma zod, valeurs initiales et
 * corps de requête. L'entreprise est obligatoire sans candidature liée.
 */
import { z } from 'zod';
import type {
  RealInterview,
  RealInterviewCreate,
  RealInterviewKind,
  RealInterviewOutcome,
} from '../../api/types';
import { REAL_INTERVIEW_KINDS, REAL_INTERVIEW_OUTCOMES } from '../../lib/enums';

export const realInterviewSchema = z
  .object({
    application_id: z.string(),
    company: z.string().trim().max(200, '200 caractères au maximum.'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indiquez la date de l'entretien."),
    round_number: z
      .number({ error: 'Indiquez le numéro du tour.' })
      .int()
      .min(1, 'Le tour commence à 1.')
      .max(20),
    kind: z.enum(REAL_INTERVIEW_KINDS as [RealInterviewKind, ...RealInterviewKind[]]),
    questions_asked: z.string().max(5000, '5 000 caractères au maximum.'),
    went_well: z.string().max(5000, '5 000 caractères au maximum.'),
    went_badly: z.string().max(5000, '5 000 caractères au maximum.'),
    feeling: z.string(),
    outcome: z.enum(REAL_INTERVIEW_OUTCOMES as [RealInterviewOutcome, ...RealInterviewOutcome[]]),
  })
  .superRefine((value, ctx) => {
    if (!value.application_id && !value.company) {
      ctx.addIssue({
        code: 'custom',
        path: ['company'],
        message: "Indiquez l'entreprise, ou choisissez une candidature.",
      });
    }
  });

export type RealInterviewFormValues = z.infer<typeof realInterviewSchema>;

export const REAL_INTERVIEW_FIELDS = [
  'application_id',
  'company',
  'date',
  'round_number',
  'kind',
  'questions_asked',
  'went_well',
  'went_badly',
  'feeling',
  'outcome',
] as const satisfies readonly (keyof RealInterviewFormValues)[];

export function toRealInterviewValues(
  interview?: RealInterview | null,
  defaults: { applicationId?: string | null; date?: string } = {},
): RealInterviewFormValues {
  return {
    application_id: interview?.application_id ?? defaults.applicationId ?? '',
    company: interview?.company ?? '',
    date: interview?.date ?? defaults.date ?? '',
    round_number: interview?.round_number ?? 1,
    kind: interview?.kind ?? 'hr',
    questions_asked: interview?.questions_asked ?? '',
    went_well: interview?.went_well ?? '',
    went_badly: interview?.went_badly ?? '',
    feeling: interview?.feeling ? String(interview.feeling) : '',
    outcome: interview?.outcome ?? 'pending',
  };
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export function toRealInterviewBody(values: RealInterviewFormValues): RealInterviewCreate {
  return {
    application_id: values.application_id || null,
    ...(values.company.trim() ? { company: values.company.trim() } : {}),
    date: values.date,
    round_number: values.round_number,
    kind: values.kind,
    questions_asked: orNull(values.questions_asked),
    went_well: orNull(values.went_well),
    went_badly: orNull(values.went_badly),
    feeling: values.feeling ? Number(values.feeling) : null,
    outcome: values.outcome,
  };
}

/** Libellés du ressenti, de 1 à 5. */
export const FEELING_LABELS: Record<string, string> = {
  '1': 'Très mal',
  '2': 'Mal',
  '3': 'Mitigé',
  '4': 'Bien',
  '5': 'Très bien',
};
