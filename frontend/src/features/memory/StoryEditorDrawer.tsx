/**
 * Panneau de création ou de modification d'une réalisation STAR.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useCreateStory, useDeleteStory, useUpdateStory } from '../../api/stories';
import type { CareerStory } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Drawer } from '../../design/components/Drawer';
import { Field, FormAlert, TextArea, TextInput } from '../../design/components/Field';
import { TagInput } from '../../design/components/TagInput';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { applyServerErrors } from '../../lib/forms';
import styles from './Memory.module.css';
import {
  STAR_PARTS,
  STORY_FIELDS,
  storySchema,
  type StoryFormValues,
  toStoryBody,
  toStoryFormValues,
} from './storyForm';

interface StoryEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  story?: CareerStory | null;
}

export function StoryEditorDrawer({ open, onClose, story }: StoryEditorDrawerProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={story ? 'Modifier la réalisation' : 'Nouvelle réalisation'}
      description="Le format STAR rend une réussite facile à raconter en entretien."
    >
      {open && <StoryEditor key={story?.id ?? 'new'} story={story} onDone={onClose} />}
    </Drawer>
  );
}

function StoryEditor({ story, onDone }: { story?: CareerStory | null; onDone: () => void }) {
  const create = useCreateStory();
  const update = useUpdateStory();
  const remove = useDeleteStory();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<StoryFormValues>({
    resolver: zodResolver(storySchema),
    defaultValues: toStoryFormValues(story),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (story) await update.mutateAsync({ id: story.id, patch: toStoryBody(values) });
      else await create.mutateAsync(toStoryBody(values));
      toast.success(story ? 'Réalisation enregistrée.' : 'Réalisation ajoutée à votre mémoire.');
      onDone();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, STORY_FIELDS));
    }
  });

  return (
    <form
      className={styles.form}
      onSubmit={onSubmit}
      noValidate
      aria-label={story ? 'Modifier la réalisation' : 'Nouvelle réalisation'}
    >
      <FormAlert>{formError}</FormAlert>
      <Field label="Titre" error={errors.title?.message}>
        {(c) => (
          <TextInput
            {...c}
            {...register('title')}
            placeholder="Diviser par dix le temps de réponse d'une API"
          />
        )}
      </Field>
      {STAR_PARTS.map((partDef) => (
        <Field
          key={partDef.key}
          label={partDef.label}
          hint={partDef.hint}
          error={errors[partDef.key]?.message}
        >
          {(c) => <TextArea {...c} {...register(partDef.key)} rows={3} />}
        </Field>
      ))}
      <Controller
        control={control}
        name="skills"
        render={({ field }) => (
          <Field label="Compétences mobilisées" hint="Entrée ou virgule après chaque compétence.">
            {(c) => (
              <TagInput
                {...c}
                value={field.value}
                onChange={field.onChange}
                maxTags={20}
                maxTagLength={80}
              />
            )}
          </Field>
        )}
      />
      <div className={styles.formActions}>
        <Button type="submit" loading={create.isPending || update.isPending}>
          {story ? 'Enregistrer' : 'Ajouter à ma mémoire'}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        {story && (
          <Button
            variant="ghost"
            className={styles.deleteButton}
            onClick={() => setConfirmDelete(true)}
          >
            Supprimer
          </Button>
        )}
      </div>
      {story && (
        <ConfirmDialog
          open={confirmDelete}
          title="Supprimer cette réalisation ?"
          confirmLabel="Supprimer la réalisation"
          loading={remove.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() =>
            remove.mutate(story.id, {
              onSuccess: () => {
                toast.success('Réalisation supprimée.');
                setConfirmDelete(false);
                onDone();
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          La note dont elle est tirée, s'il y en a une, reste dans votre journal de bord.
        </ConfirmDialog>
      )}
    </form>
  );
}
