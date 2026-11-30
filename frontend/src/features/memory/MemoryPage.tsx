/**
 * Mémoire de carrière (`/app/memory`) : les réalisations au format STAR,
 * tirées du journal par l'IA ou écrites à la main, réutilisées pour préparer
 * les entretiens, l'entretien annuel ou une négociation de salaire.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useStories } from '../../api/stories';
import type { CareerStory } from '../../api/types';
import { Button, ButtonLink } from '../../design/components/Button';
import { TextInput } from '../../design/components/Field';
import { PlusIcon, SearchIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './Memory.module.css';
import { StoryEditorDrawer } from './StoryEditorDrawer';
import { STAR_PARTS } from './storyForm';

export function MemoryPage() {
  useDocumentTitle('Mémoire de carrière');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const stories = useStories(q);
  const [editing, setEditing] = useState<CareerStory | null>(null);
  const [creating, setCreating] = useState(false);
  const items = stories.data?.items ?? [];

  return (
    <>
      <PageHeader
        title="Mémoire de carrière"
        description="Vos réalisations au format STAR, prêtes à être racontées en entretien."
        actions={
          <Button icon={<PlusIcon />} onClick={() => setCreating(true)}>
            Ajouter une réalisation
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <SearchIcon />
          <span className="visually-hidden">Rechercher une réalisation</span>
          <TextInput
            type="search"
            value={search}
            placeholder="Titre, compétence, résultat…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {stories.isSuccess && (
          <p className={styles.count}>
            {stories.data.total} réalisation{stories.data.total > 1 ? 's' : ''}
          </p>
        )}
      </div>

      {stories.isPending && <LoadingState label="Chargement de votre mémoire…" />}
      {stories.isError && (
        <ErrorState message={errorMessage(stories.error)} onRetry={() => void stories.refetch()} />
      )}
      {stories.isSuccess && items.length === 0 && !q && (
        <EmptyState
          title="Votre mémoire de carrière est vide."
          hour="noon"
          action={
            <div className={styles.emptyActions}>
              <ButtonLink to="/app/journal">Ouvrir le journal de bord</ButtonLink>
              <Button variant="secondary" onClick={() => setCreating(true)}>
                Écrire une réalisation
              </Button>
            </div>
          }
        >
          Notez vos réussites dans le journal de bord, puis choisissez « Extraire mes réalisations »
          sur une note. Vous pouvez aussi en écrire une vous-même.
        </EmptyState>
      )}
      {stories.isSuccess && items.length === 0 && q && (
        <p className={styles.quiet}>Aucune réalisation ne correspond à « {q} ».</p>
      )}

      {items.length > 0 && (
        <ul className={styles.grid}>
          {items.map((story) => (
            <li key={story.id} className={styles.card}>
              <h2 className={styles.cardTitle}>{story.title}</h2>
              {story.skills.length > 0 && (
                <ul className={styles.skills} aria-label="Compétences">
                  {story.skills.map((skill) => (
                    <li key={skill} className={styles.skill}>
                      {skill}
                    </li>
                  ))}
                </ul>
              )}
              <dl className={styles.star}>
                {STAR_PARTS.map((part) => (
                  <div key={part.key} className={styles.starRow} data-part={part.key}>
                    <dt>{part.label}</dt>
                    <dd>{story[part.key]}</dd>
                  </div>
                ))}
              </dl>
              <div className={styles.cardFooter}>
                {story.source_note_id ? (
                  <Link to="/app/journal" className={styles.source}>
                    Tirée du journal de bord
                  </Link>
                ) : (
                  <span className={styles.source}>Écrite à la main</span>
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditing(story)}>
                  Modifier
                  <span className="visually-hidden"> la réalisation « {story.title} »</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <StoryEditorDrawer
        open={creating || editing !== null}
        story={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
      />
    </>
  );
}
