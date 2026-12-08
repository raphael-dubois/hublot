/**
 * Contrôle de la taille d'une réponse orale avant l'envoi : au-delà de
 * `max_audio_bytes`, la salle reçoit la même erreur que le `413` du serveur.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_AUDIO_BYTES, oversizedAnswerError } from './sizeLimit';

const voice = (bytes: number) =>
  ({ kind: 'voice', blob: new Blob([new Uint8Array(bytes)]), durationMs: 1000 }) as const;

describe('oversizedAnswerError', () => {
  it('lets an answer at the limit through', () => {
    expect(oversizedAnswerError(voice(1024), 1024)).toBeNull();
    expect(oversizedAnswerError({ kind: 'text', text: 'Bonjour' }, 1)).toBeNull();
  });

  it('refuses a recording above the limit with the 413 of the contract', () => {
    const error = oversizedAnswerError(voice(2 * 1024 * 1024 + 1), 2 * 1024 * 1024);
    expect(error).not.toBeNull();
    expect(error?.status).toBe(413);
    expect(error?.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error?.message).toMatch(/dépasse 2 Mo/);
    expect(error?.message).toMatch(/Répondez par écrit/);
  });

  it('falls back on the 10 MiB limit of the contract', () => {
    expect(DEFAULT_MAX_AUDIO_BYTES).toBe(10 * 1024 * 1024);
  });
});
