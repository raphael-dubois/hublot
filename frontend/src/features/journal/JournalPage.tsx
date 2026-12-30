/**
 * Journal de bord (`/app/journal`) : les notes en registre daté, filtrées par
 * type ou par recherche, et l'éditeur en panneau latéral.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useNotes } from '../../api/notes';
import type { Note, NoteKind } from '../../api/types';
import { Button } from '../../design/components/Button';
import { TextInput } from '../../design/components/Field';
import { LockIcon, PlusIcon, SearchIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { Segmented } from '../../design/components/Segmented';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { parseDate } from '../../lib/dates';
import { isOneOf, NOTE_KINDS } from '../../lib/enums';
import { noteKindLabels } from '../../lib/labels';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './Journal.module.css';
import { NoteEditorDrawer } from './NoteEditorDrawer';

type KindFilter = NoteKind | 'all';

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });

function excerpt(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function JournalPage() {
  useDocumentTitle('Journal de bord');
  const [params, setParams] = useSearchParams();
  const kindParam = params.get('kind');
  const kind: KindFilter = isOneOf(NOTE_KINDS, kindParam) ? kindParam : 'all';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebouncedValue(search.trim());
  const notes = useNotes({ kind: kind === 'all' ? undefined : kind, q: q || undefined });
  const [editing, setEditing] = useState<Note | null>(null);
  const [creating, setCreating] = useState(false);

  const setParam = (key: string, value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const filtered = kind !== 'all' || q !== '';
  const items = notes.data?.items ?? [];

  return (
    <>
      <PageHeader
        title="Journal de bord"
        description="Vos notes de travail et de préparation. Hublot AI en tire vos réalisations, sauf les notes privées."
        actions={
          <Button icon={<PlusIcon />} onClick={() => setCreating(true)}>
            Nouvelle note
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <Segmented<KindFilter>
          label="Type de note"
          name="note-kind"
          value={kind}
          onChange={(value) => setParam('kind', value === 'all' ? '' : value)}
          options={[
            { value: 'all', label: 'Toutes' },
            ...NOTE_KINDS.map((k) => ({ value: k, label: noteKindLabels[k] })),
          ]}
        />
        <label className={styles.search}>
          <SearchIcon />
          <span className="visually-hidden">Rechercher dans le journal</span>
          <TextInput
            type="search"
            value={search}
            placeholder="Rechercher"
            onChange={(event) => {
              setSearch(event.target.value);
              setParam('q', event.target.value.trim());
            }}
          />
        </label>
      </div>

      {notes.isPending && <LoadingState label="Chargement du journal…" />}
      {notes.isError && (
        <ErrorState message={errorMessage(notes.error)} onRetry={() => void notes.refetch()} />
      )}
      {notes.isSuccess && items.length === 0 && !filtered && (
        <EmptyState
          title="Votre journal de bord est vide."
          action={
            <Button icon={<PlusIcon />} onClick={() => setCreating(true)}>
              Écrire ma première note
            </Button>
          }
        >
          Notez vos réussites, vos difficultés et vos préparations d'entretien : Hublot AI en tirera
          vos réalisations au format STAR.
        </EmptyState>
      )}
      {notes.isSuccess && items.length === 0 && filtered && (
        <p className={styles.noResult}>
          Aucune note ne correspond à ces filtres.{' '}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setSearch('');
              setParams({}, { replace: true });
            }}
          >
            Effacer les filtres
          </button>
        </p>
      )}
      {items.length > 0 && (
        <ol className={styles.log} aria-label="Notes, de la plus récente à la plus ancienne">
          {items.map((note) => {
            const date = parseDate(note.updated_at);
            return (
              <li key={note.id} className={styles.entry}>
                <time className={styles.date} dateTime={note.updated_at}>
                  <span className={styles.day}>{dayFormat.format(date)}</span>
                  <span className={styles.month}>{monthFormat.format(date)}</span>
                </time>
                <button
                  type="button"
                  className={styles.entryButton}
                  onClick={() => setEditing(note)}
                >
                  <span className={styles.entryHead}>
                    <span className={styles.entryTitle}>{note.title}</span>
                    {note.is_private && (
                      <span className={styles.private}>
                        <LockIcon size={14} />
                        Privée
                      </span>
                    )}
                  </span>
                  <span className={styles.entryExcerpt}>{excerpt(note.content)}</span>
                  <span className={styles.entryTags}>
                    <span className={styles.kind}>{noteKindLabels[note.kind]}</span>
                    {note.tags.map((tag) => (
                      <span key={tag} className={styles.tag}>
                        {tag}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <NoteEditorDrawer
        open={creating || editing !== null}
        note={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
      />
    </>
  );
}
