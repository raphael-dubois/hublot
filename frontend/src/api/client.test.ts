/**
 * Tests du client API : conversion des réponses en `ApiError`, gestion du
 * 401 (session expirée), erreurs réseau et réponses sans corps.
 */
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { server } from '../mocks/node';
import { api, ApiError, buildUrl, isApiError, onSessionExpired, parseApiError } from './client';

afterEach(() => onSessionExpired(null));

describe('parseApiError', () => {
  it('reads code, message and details from the contract error body', async () => {
    const response = new Response(
      JSON.stringify({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
          details: { email: 'Adresse e-mail invalide.' },
        },
      }),
      { status: 422, headers: { 'Content-Type': 'application/json' } },
    );

    const error = await parseApiError(response);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Certains champs sont invalides.');
    expect(error.details).toEqual({ email: 'Adresse e-mail invalide.' });
    expect(error.isValidation).toBe(true);
  });

  it('falls back to a status-based code when the body is not JSON', async () => {
    const response = new Response('<html>Bad Gateway</html>', { status: 502 });

    const error = await parseApiError(response);

    expect(error.code).toBe('AI_PROVIDER_ERROR');
    expect(error.details).toBeNull();
    expect(error.message).toMatch(/réponse inattendue/);
  });

  it('keeps the readable AI error that the API now sends with a 503', async () => {
    const response = Response.json(
      { error: { code: 'AI_PROVIDER_ERROR', message: 'Le service IA ne répond pas.' } },
      { status: 503 },
    );

    const error = await parseApiError(response);

    expect(error.code).toBe('AI_PROVIDER_ERROR');
    expect(error.message).toBe('Le service IA ne répond pas.');
  });

  it('reads a non-JSON 503 as an AI error that can be retried', async () => {
    const error = await parseApiError(new Response('Service Unavailable', { status: 503 }));

    expect(error.code).toBe('AI_PROVIDER_ERROR');
  });

  it('explains a 429 even when a proxy answers with its own HTML page', async () => {
    const response = new Response('<html>You are being rate limited</html>', { status: 429 });

    const error = await parseApiError(response);

    expect(error.code).toBe('RATE_LIMITED');
    expect(error.message).toMatch(/Trop de tentatives/);
  });

  it('ignores malformed details', async () => {
    const response = Response.json(
      { error: { code: 'NOT_FOUND', message: 'Introuvable.', details: ['oops'] } },
      { status: 404 },
    );

    const error = await parseApiError(response);

    expect(error.code).toBe('NOT_FOUND');
    expect(error.details).toBeNull();
  });
});

describe('request', () => {
  it('returns parsed JSON on success', async () => {
    await expect(api.get('/health')).resolves.toEqual({ status: 'ok', database: 'ok' });
  });

  it('turns contract errors into ApiError with field details', async () => {
    const error: unknown = await api
      .post('/auth/register', { email: 'pas-un-email', password: 'court', display_name: '' })
      .catch((e: unknown) => e);

    expect(isApiError(error, 'VALIDATION_ERROR')).toBe(true);
    expect((error as ApiError).details).toMatchObject({
      email: expect.any(String) as string,
      password: expect.any(String) as string,
      display_name: expect.any(String) as string,
    });
  });

  it('calls the session-expired handler on 401', async () => {
    const handler = vi.fn();
    onSessionExpired(handler);

    await expect(api.get('/applications')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(handler).toHaveBeenCalledOnce();
  });

  it('does not call the session-expired handler when the guard is skipped', async () => {
    const handler = vi.fn();
    onSessionExpired(handler);

    await expect(
      api.post(
        '/auth/login',
        { email: 'x@example.com', password: 'mauvais-mot-de-passe' },
        { skipSessionGuard: true },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('reports unreachable servers as NETWORK_ERROR', async () => {
    server.use(http.get('/api/health', () => HttpResponse.error()));

    await expect(api.get('/health')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('resolves to undefined on 204 No Content', async () => {
    server.use(http.delete('/api/notes/:id', () => new HttpResponse(null, { status: 204 })));

    await expect(api.delete('/notes/abc')).resolves.toBeUndefined();
  });
});

describe('buildUrl', () => {
  it('prefixes /api and drops empty query values', () => {
    expect(
      buildUrl('/applications', { status: 'applied', q: '', contract_type: undefined, limit: 20 }),
    ).toBe('/api/applications?status=applied&limit=20');
  });
});
