/**
 * Ajout d'une compétence à la main : un nom, et où l'on en est.
 */
import { type SubmitEvent, useState } from 'react';
import { useAddSkill } from '../../api/skills';
import { isApiError } from '../../api/client';
import type { SkillStatus } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { Field, TextInput } from '../../design/components/Field';
import { Segmented } from '../../design/components/Segmented';
import { useToast } from '../../design/components/toastContext';
import { focusOnOpen } from '../../design/components/useModalDialog';
import { errorMessage } from '../../lib/errors';
import { skillStatusLabels } from '../../lib/labels';
import styles from './Skills.module.css';

const CHOICES = (['to_learn', 'learning', 'acquired'] as const).map((value) => ({
  value,
  label: skillStatusLabels[value],
}));

export function AddSkillDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} title="Ajouter une compétence">
      <AddSkillForm onDone={onClose} />
    </Drawer>
  );
}

function AddSkillForm({ onDone }: { onDone: () => void }) {
  const add = useAddSkill();
  const toast = useToast();
  const [name, setName] = useState('');
  const [status, setStatus] = useState<SkillStatus>('to_learn');
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Écrivez le nom de la compétence.');
      return;
    }
    add.mutate(
      { name: name.trim(), status },
      {
        onSuccess: (skill) => {
          toast.success(`${skill.name} est dans votre suivi.`);
          onDone();
        },
        onError: (failure) =>
          setError((isApiError(failure) && failure.details?.name) || errorMessage(failure)),
      },
    );
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <Field label="Compétence" hint="Un outil, une langue, un savoir-faire." error={error}>
        {(c) => (
          <TextInput
            {...c}
            value={name}
            maxLength={80}
            ref={focusOnOpen}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <Segmented<SkillStatus>
        label="Où en êtes-vous ?"
        name="new-skill-status"
        value={status}
        options={CHOICES}
        onChange={setStatus}
      />
      <Button type="submit" loading={add.isPending}>
        Ajouter la compétence
      </Button>
    </form>
  );
}
