/**
 * Panneau d'écriture d'une note du journal de bord : création, modification,
 * suppression, et bascule « Note privée ».
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useApplicationOptions } from '../../api/applications';
import { useCreateNote, useDeleteNote, useUpdateNote } from '../../api/notes';
import type { Note } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Drawer } from '../../design/components/Drawer';
import { Field, FormAlert, Select, TextArea, TextInput } from '../../design/components/Field';
import { TagInput } from '../../design/components/TagInput';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../design/components/toastContext';
import { NOTE_KINDS } from '../../lib/enums';
import { applyServerErrors } from '../../lib/forms';
import { noteKindLabels } from '../../lib/labels';
import styles from './Journal.module.css';
import {
  NOTE_FIELDS,
  type NoteDefaults,
  noteSchema,
  type NoteFormValues,
  toNoteBody,
  toNoteFormValues,
} from './noteForm';
import { PrivateToggle } from './PrivateToggle';
import { StoryExtraction } from './StoryExtraction';

interface NoteEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  note?: Note | null;
  defaults?: NoteDefaults;
}

export function NoteEditorDrawer({ open, onClose, note, defaults }: NoteEditorDrawerProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={note ? 'Modifier la note' : 'Nouvelle note'}
    >
      {open && (
        <NoteEditor key={note?.id ?? 'new'} note={note} defaults={defaults} onDone={onClose} />
      )}
    </Drawer>
  );
}

interface NoteEditorProps {
  note?: Note | null;
  defaults?: NoteDefaults;
  onDone: () => void;
}

export function NoteEditor({ note, defaults, onDone }: NoteEditorProps) {
  const create = useCreateNote();
  const update = useUpdateNote();
  const remove = useDeleteNote();
  const applications = useApplicationOptions(note?.application_id ?? defaults?.application_id);
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: toNoteFormValues(note, defaults),
  });
  const isPrivate = useWatch({ control, name: 'is_private' });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = toNoteBody(values);
    try {
      if (note) await update.mutateAsync({ id: note.id, patch: body });
      else await create.mutateAsync(body);
      toast.success(note ? 'Note enregistrée.' : 'Note ajoutée au journal de bord.');
      onDone();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, NOTE_FIELDS));
    }
  });

  return (
    <form
      className={styles.editor}
      onSubmit={onSubmit}
      noValidate
      aria-label={note ? 'Modifier la note' : 'Nouvelle note'}
      data-private={isPrivate || undefined}
    >
      <FormAlert>{formError}</FormAlert>
      <Field label="Titre" error={errors.title?.message}>
        {(c) => (
          <TextInput {...c} {...register('title')} placeholder="Migration de la base clients" />
        )}
      </Field>
      <Field
        label="Note"
        hint="Texte libre. Décrivez le contexte, ce que vous avez fait et le résultat."
        error={errors.content?.message}
      >
        {(c) => <TextArea {...c} {...register('content')} rows={10} className={styles.content} />}
      </Field>
      <div className={styles.editorGrid}>
        <Field label="Type" error={errors.kind?.message}>
          {(c) => (
            <Select {...c} {...register('kind')}>
              {NOTE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {noteKindLabels[kind]}
                </option>
              ))}
            </Select>
          )}
        </Field>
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
      </div>
      <Controller
        control={control}
        name="tags"
        render={({ field }) => (
          <Field label="Étiquettes" hint="Entrée ou virgule après chaque étiquette.">
            {(c) => (
              <TagInput
                {...c}
                value={field.value}
                onChange={field.onChange}
                maxTags={20}
                maxTagLength={40}
                placeholder="postgres, management…"
              />
            )}
          </Field>
        )}
      />
      <Controller
        control={control}
        name="is_private"
        render={({ field }) => <PrivateToggle checked={field.value} onChange={field.onChange} />}
      />

      {note && <StoryExtraction note={note} isPrivate={isPrivate} dirty={isDirty} />}

      <div className={styles.editorActions}>
        <Button type="submit" loading={create.isPending || update.isPending}>
          {note ? 'Enregistrer' : 'Ajouter au journal'}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        {note && (
          <Button
            variant="ghost"
            className={styles.deleteButton}
            onClick={() => setConfirmDelete(true)}
          >
            Supprimer
          </Button>
        )}
      </div>

      {note && (
        <ConfirmDialog
          open={confirmDelete}
          title="Supprimer cette note ?"
          confirmLabel="Supprimer la note"
          loading={remove.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() =>
            remove.mutate(note.id, {
              onSuccess: () => {
                toast.success('Note supprimée.');
                setConfirmDelete(false);
                onDone();
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          Les réalisations déjà extraites de cette note restent dans votre mémoire de carrière.
        </ConfirmDialog>
      )}
    </form>
  );
}
