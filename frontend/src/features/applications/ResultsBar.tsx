/**
 * Ligne des résultats, quand un filtre est actif : combien de candidatures, une
 * étiquette par filtre à retirer d'un clic, et de quoi garder ces filtres sous
 * un nom.
 */
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { isApiError } from '../../api/client';
import { useDeleteSavedFilter, useSaveFilter } from '../../api/savedFilters';
import type { SavedFilter } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Field, TextInput } from '../../design/components/Field';
import { BookmarkIcon, CloseIcon } from '../../design/components/icons';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import styles from './Filters.module.css';
import { type ActiveFilter, type ApplicationFilter, countLabel } from './filters';

interface ResultsBarProps {
  /** Un filtre ou une recherche est en cours ; sinon, la ligne reste vide. */
  active: boolean;
  /** Nombre de candidatures trouvées ; `null` tant qu'il n'est pas connu. */
  total: number | null;
  tags: ActiveFilter[];
  onChange: (filter: ApplicationFilter) => void;
  onClear: () => void;
  /** Filtres en cours, tels qu'ils seraient enregistrés. */
  query: string;
  saved: SavedFilter[];
  applied: SavedFilter | undefined;
}

export function ResultsBar({ active, total, tags, onChange, onClear, ...saving }: ResultsBarProps) {
  const list = useRef<HTMLUListElement>(null);
  const removed = useRef<number | null>(null);

  // Au clavier, retirer une étiquette mène à la suivante, puis à « Tout effacer ».
  useEffect(() => {
    if (removed.current === null) return;
    const buttons = list.current?.querySelectorAll<HTMLElement>('button');
    buttons?.[Math.min(removed.current, buttons.length - 1)]?.focus();
    removed.current = null;
  }, [tags]);

  return (
    <div className={active ? styles.results : undefined}>
      {/* Annoncé quand il change : la région existe donc avant le premier filtre. */}
      <p className={styles.total} aria-live="polite">
        {active &&
          (total === 0
            ? 'Aucune candidature ne correspond à ces filtres.'
            : total !== null && countLabel(total))}
      </p>
      {active && (
        <>
          <ul ref={list} className={styles.tags} aria-label="Filtres actifs">
            {tags.map((tag, i) => (
              <li key={tag.id}>
                <button
                  type="button"
                  className={styles.tag}
                  aria-label={`Retirer le filtre ${tag.label}`}
                  onClick={() => {
                    removed.current = i;
                    onChange(tag.without);
                  }}
                >
                  {tag.label}
                  <CloseIcon size={14} />
                </button>
              </li>
            ))}
            <li>
              <button type="button" className={styles.linkButton} onClick={onClear}>
                Tout effacer
              </button>
            </li>
          </ul>
          <Saving {...saving} />
        </>
      )}
    </div>
  );
}

/** Garder ces filtres, ou renommer et supprimer celui qui est appliqué. */
function Saving({ query, saved, applied }: Pick<ResultsBarProps, 'query' | 'saved' | 'applied'>) {
  const remove = useDeleteSavedFilter();
  const toast = useToast();
  const [naming, setNaming] = useState(false);
  /** Le formulaire vient de se fermer : le focus revient au bouton qui l'a remplacé. */
  const [named, setNamed] = useState(false);

  if (naming)
    return (
      <NameForm
        query={query}
        saved={saved}
        applied={applied}
        onClose={() => {
          setNaming(false);
          setNamed(true);
        }}
      />
    );
  return (
    <div className={styles.saving}>
      <button
        type="button"
        className={styles.linkButton}
        autoFocus={named}
        onClick={() => setNaming(true)}
      >
        {!applied && <BookmarkIcon size={16} />}
        {applied ? 'Renommer le filtre' : 'Enregistrer ces filtres'}
      </button>
      {applied && (
        <button
          type="button"
          className={styles.linkButton}
          disabled={remove.isPending}
          onClick={() =>
            remove.mutate(applied.id, {
              onSuccess: () => toast.success(`Filtre « ${applied.name} » supprimé.`),
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          Supprimer le filtre
        </button>
      )}
    </div>
  );
}

/** Nom d'un filtre : à créer, ou à changer s'il est déjà enregistré. */
function NameForm({
  query,
  saved,
  applied,
  onClose,
}: Pick<ResultsBarProps, 'query' | 'saved' | 'applied'> & { onClose: () => void }) {
  const save = useSaveFilter();
  const toast = useToast();
  const [name, setName] = useState(applied?.name ?? '');
  const [error, setError] = useState<string>();
  /** Filtre qui porte déjà ce nom : on propose de le remplacer. */
  const [taken, setTaken] = useState<SavedFilter>();

  const submit = (id?: string) =>
    save.mutate(
      { id, name: name.trim(), query },
      {
        onSuccess: () => {
          toast.success(applied ? 'Filtre renommé.' : 'Filtre enregistré.');
          onClose();
        },
        onError: (failure) => {
          const details = isApiError(failure) ? failure.details : null;
          setError(details ? Object.values(details).join(' ') : errorMessage(failure));
          if (!applied && isApiError(failure, 'CONFLICT')) setTaken(sameName(saved, name));
        },
      },
    );

  return (
    <form
      className={styles.nameForm}
      aria-label={applied ? 'Renommer le filtre' : 'Enregistrer ces filtres'}
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (name.trim()) submit(applied?.id);
        else setError('Donnez un nom à ce filtre.');
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <Field label="Nom du filtre" hideLabel error={error} className={styles.nameField}>
        {(control) => (
          <TextInput
            {...control}
            autoFocus
            value={name}
            maxLength={60}
            placeholder="Nom du filtre"
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
              setTaken(undefined);
            }}
          />
        )}
      </Field>
      {taken ? (
        <Button size="sm" loading={save.isPending} onClick={() => submit(taken.id)}>
          Le remplacer
        </Button>
      ) : (
        <Button type="submit" size="sm" loading={save.isPending}>
          {applied ? 'Renommer' : 'Enregistrer'}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onClose}>
        Annuler
      </Button>
    </form>
  );
}

function sameName(filters: SavedFilter[], name: string): SavedFilter | undefined {
  return filters.find((filter) => filter.name.toLowerCase() === name.trim().toLowerCase());
}
