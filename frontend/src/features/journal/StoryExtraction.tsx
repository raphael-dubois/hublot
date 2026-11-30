/**
 * « Extraire mes réalisations » : l'IA tire de la note de 0 à 3 histoires
 * STAR (`POST /api/notes/{id}/extract-stories`). Désactivé pour une note
 * privée, qui n'est jamais envoyée à l'IA.
 */
import { useId } from 'react';
import { Link } from 'react-router';
import { isApiError } from '../../api/client';
import { useExtractStories } from '../../api/notes';
import type { Note } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { QuotaIndicator } from '../../components/QuotaIndicator';
import { Button } from '../../design/components/Button';
import { LockIcon, SparkIcon } from '../../design/components/icons';
import { formatDate } from '../../lib/dates';
import styles from './Journal.module.css';

interface StoryExtractionProps {
  note: Note;
  /** État de la bascule dans le formulaire (peut différer de la version enregistrée). */
  isPrivate: boolean;
  /** Le formulaire contient des modifications non enregistrées. */
  dirty: boolean;
}

export function StoryExtraction({ note, isPrivate, dirty }: StoryExtractionProps) {
  const extract = useExtractStories();
  const reasonId = useId();
  const locked = isPrivate || note.is_private;
  const reason = locked
    ? "Cette note est privée : elle n'est jamais envoyée à l'IA."
    : dirty
      ? "Enregistrez d'abord vos modifications : l'extraction porte sur la note enregistrée."
      : null;

  return (
    <section className={styles.extract} aria-labelledby={`${reasonId}-title`}>
      <h3 id={`${reasonId}-title`} className={styles.extractTitle}>
        Mémoire de carrière
      </h3>
      <p className={styles.extractText}>
        L'IA repère dans cette note jusqu'à trois réalisations au format STAR : situation, tâche,
        action, résultat.
      </p>
      {note.stories_extracted_at && (
        <p className={styles.muted}>
          Dernière extraction le {formatDate(note.stories_extracted_at)}.
        </p>
      )}
      <div className={styles.extractActions}>
        <Button
          variant="secondary"
          icon={<SparkIcon />}
          disabled={reason !== null}
          aria-describedby={reason ? reasonId : undefined}
          loading={extract.isPending}
          onClick={() => extract.mutate(note.id)}
        >
          Extraire mes réalisations
        </Button>
        {!locked && <QuotaIndicator />}
      </div>
      {reason && (
        <p id={reasonId} className={styles.extractReason}>
          {locked && <LockIcon size={14} />}
          {reason}
        </p>
      )}

      {extract.isError &&
        (isApiError(extract.error, 'NOTE_PRIVATE') ? (
          <p className={styles.extractReason} role="alert">
            <LockIcon size={14} />
            {extract.error.message}
          </p>
        ) : (
          <AiErrorNotice error={extract.error} onRetry={() => extract.mutate(note.id)} />
        ))}

      {extract.isSuccess && (
        <div className={styles.extractResult} role="status">
          {extract.data.items.length === 0 ? (
            <p>
              Aucune réalisation trouvée dans cette note. Décrivez le contexte, ce que vous avez
              fait et le résultat obtenu, puis réessayez.
            </p>
          ) : (
            <>
              <p>
                {extract.data.items.length === 1
                  ? '1 réalisation ajoutée à votre mémoire de carrière :'
                  : `${extract.data.items.length} réalisations ajoutées à votre mémoire de carrière :`}
              </p>
              <ul>
                {extract.data.items.map((story) => (
                  <li key={story.id}>{story.title}</li>
                ))}
              </ul>
              <Link to="/app/memory">Ouvrir la mémoire de carrière</Link>
            </>
          )}
        </div>
      )}
    </section>
  );
}
