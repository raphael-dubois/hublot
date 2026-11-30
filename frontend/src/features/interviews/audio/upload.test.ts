// @vitest-environment node
/**
 * Intégration : le WAV produit par l'encodeur est accepté par la route
 * `POST /api/mock-interviews/{id}/answer` du backend simulé, qui refuse tout
 * fichier qui n'est pas mono, 16 kHz, 16 bits (comme le contrat l'exige).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, isApiError } from '../../../api/client';
import { sendAnswer } from '../../../api/interviews';
import type { MockInterviewStart } from '../../../api/types';
import { loginAsDemo } from '../../../test/utils';
import { chunksToWavBlob, encodeWav } from './wavEncoder';

function sine(seconds: number, rate: number): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / rate),
  );
}

let interviewId: string;

// Environnement Node : `Blob`, `FormData` et `fetch` viennent tous de Node (jsdom
// fournit ses propres `Blob`/`FormData`, que le `fetch` natif refuse). Une
// adresse de base permet de résoudre les URL relatives `/api/...`.
beforeAll(() => {
  vi.stubGlobal('location', new URL('http://localhost/'));
});

beforeEach(async () => {
  await loginAsDemo();
  const started = await api.post<MockInterviewStart>('/mock-interviews', {
    kind: 'hr',
    difficulty: 'standard',
    question_count: 3,
    application_id: null,
    language: 'fr',
  });
  interviewId = started.interview.id;
});

describe('voice answer upload', () => {
  it('accepts the encoder output and returns the next question', async () => {
    const blob = chunksToWavBlob([sine(1, 48_000), sine(1, 48_000)], 48_000);

    const result = await sendAnswer(interviewId, 0, { kind: 'voice', blob, durationMs: 2000 });

    expect(result.answered_turn.answer_mode).toBe('voice');
    expect(result.answered_turn.answer_duration_ms).toBe(2000);
    expect(result.answered_turn.answer_transcript).toMatch(/Réponse orale de 2 secondes/);
    expect(result.next_turn?.index).toBe(1);
  });

  it('is refused with 415 when the WAV is not 16 kHz', async () => {
    const blob = new Blob([encodeWav(sine(0.5, 44_100), 44_100)], { type: 'audio/wav' });

    const error: unknown = await sendAnswer(interviewId, 0, {
      kind: 'voice',
      blob,
      durationMs: 500,
    }).catch((e: unknown) => e);

    expect(isApiError(error, 'UNSUPPORTED_MEDIA')).toBe(true);
  });
});
