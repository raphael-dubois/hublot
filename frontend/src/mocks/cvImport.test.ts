// @vitest-environment node
/**
 * L'import d'un CV contre le backend simulé : mêmes refus que l'API, et un
 * brouillon que `PUT /api/profile` accepte tel quel.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, isApiError } from '../api/client';
import { importCv } from '../api/profile';
import type { Profile } from '../api/types';
import { loginAsDemo } from '../test/utils';
import { resetDb } from './db';

const PDF = '%PDF-1.7\n% un CV\n%%EOF';
const file = (...parts: BlobPart[]) => new File(parts, 'cv.pdf', { type: 'application/pdf' });

beforeAll(() => {
  vi.stubGlobal('location', new URL('http://localhost/'));
});

beforeEach(async () => {
  await loginAsDemo();
});

async function refusal(sent: File): Promise<unknown> {
  const error = await importCv(sent).then(
    () => null,
    (reason: unknown) => reason,
  );
  return isApiError(error) && { status: error.status, code: error.code, details: error.details };
}

describe('POST /api/profile/import (simulated backend)', () => {
  it('proposes a profile and saves nothing', async () => {
    const before = await api.get<Profile>('/profile');
    const draft = await importCv(file(PDF));
    expect(draft.experiences).toHaveLength(3);
    expect(await api.get<Profile>('/profile')).toEqual(before);

    const { updated_at: _date, ...profile } = before;
    const saved = await api.put<Profile>('/profile', { ...profile, ...draft });
    expect(saved).toMatchObject(draft);
  });

  it('refuses what the API refuses', async () => {
    const invalid = (message: string) => ({
      status: 422,
      code: 'VALIDATION_ERROR',
      details: { file: message },
    });
    expect(await refusal(file())).toEqual(invalid('Choisissez votre CV au format PDF.'));
    expect(await refusal(file('PK, un document Word'))).toEqual(
      invalid("Ce fichier n'est pas un PDF. Exportez votre CV en PDF, puis réessayez."),
    );
    expect(await refusal(file(PDF, new Uint8Array(5 * 1024 * 1024)))).toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('asks for a Gemini key outside the demo mode', async () => {
    resetDb({ settings: { mockMode: false } });
    await loginAsDemo();
    expect(await refusal(file(PDF))).toMatchObject({ status: 409, code: 'AI_NOT_CONFIGURED' });
  });
});
