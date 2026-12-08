/**
 * Taille maximale d'une réponse orale (`config.interview.max_audio_bytes`).
 *
 * L'enregistrement s'arrête seul à `max_answer_seconds`, ce qui reste sous
 * la limite. Le contrôle évite tout de même d'envoyer un fichier que l'API
 * refuserait : l'erreur est la même que celle du serveur (`413
 * PAYLOAD_TOO_LARGE`), donc la salle propose de répondre par écrit.
 */
import { ApiError } from '../../../api/client';
import type { AnswerPayload } from '../../../api/interviews';

/** Limite du contrat (10 Mio), tant que `/api/config` n'est pas chargé. */
export const DEFAULT_MAX_AUDIO_BYTES = 10 * 1024 * 1024;

/** Erreur `PAYLOAD_TOO_LARGE` si la réponse orale dépasse `maxBytes`, sinon `null`. */
export function oversizedAnswerError(answer: AnswerPayload, maxBytes: number): ApiError | null {
  if (answer.kind !== 'voice' || answer.blob.size <= maxBytes) return null;
  const limit = Math.max(1, Math.floor(maxBytes / (1024 * 1024)));
  return new ApiError(
    413,
    'PAYLOAD_TOO_LARGE',
    `Votre réponse orale dépasse ${limit} Mo, la taille maximale acceptée. Répondez par écrit, ou enregistrez une réponse plus courte.`,
  );
}
