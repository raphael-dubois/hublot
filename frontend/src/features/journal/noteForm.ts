/**
 * Modèle du formulaire de note : schéma zod, valeurs initiales et corps de requête.
 */
import { z } from 'zod';
import type { Note, NoteCreate, NoteKind } from '../../api/types';
import { NOTE_KINDS } from '../../lib/enums';

export const noteSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Donnez un titre à la note.')
    .max(200, '200 caractères au maximum.'),
  content: z
    .string()
    .trim()
    .min(1, 'La note est vide.')
    .max(50000, '50 000 caractères au maximum.'),
  kind: z.enum(NOTE_KINDS as [NoteKind, ...NoteKind[]]),
  application_id: z.string(),
  tags: z.array(z.string()),
  is_private: z.boolean(),
});

export type NoteFormValues = z.infer<typeof noteSchema>;

export const NOTE_FIELDS = Object.keys(noteSchema.shape) as (keyof NoteFormValues)[];

export interface NoteDefaults {
  kind?: NoteKind;
  application_id?: string | null;
}

export function toNoteFormValues(note?: Note | null, defaults: NoteDefaults = {}): NoteFormValues {
  return {
    title: note?.title ?? '',
    content: note?.content ?? '',
    kind: note?.kind ?? defaults.kind ?? 'work_journal',
    application_id: note?.application_id ?? defaults.application_id ?? '',
    tags: note?.tags ?? [],
    is_private: note?.is_private ?? false,
  };
}

export function toNoteBody(values: NoteFormValues): NoteCreate {
  return {
    title: values.title.trim(),
    content: values.content.trim(),
    kind: values.kind,
    application_id: values.application_id === '' ? null : values.application_id,
    tags: values.tags,
    is_private: values.is_private,
  };
}
