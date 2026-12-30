/**
 * Outils partagés du backend simulé : réponses au format du contrat, session,
 * accès aux données de la personne connectée. Chaque fonction de Hublot écrit
 * ses routes dans son propre fichier (`mocks/features/`) avec ces outils.
 */
import { delay, HttpResponse, type HttpResponseResolver, type PathParams } from 'msw';
import type { AiSettings, Application, User } from '../api/types';
import { commit, db, defaultAi, type Owned, type StoredAi, type StoredUser, uuid } from './db';

const SESSION_COOKIE = 'hublot_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

// ---------------------------------------------------------------------------
// Réponses
// ---------------------------------------------------------------------------

export type Details = Record<string, string>;

export function json(body: unknown, status = 200, headers?: HeadersInit) {
  return HttpResponse.json(body as never, { status, headers });
}

export function noContent(headers?: HeadersInit) {
  return new HttpResponse(null, { status: 204, headers });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  details: Details | null = null,
) {
  return HttpResponse.json({ error: { code, message, details } }, { status });
}

export const errors = {
  unauthenticated: () =>
    apiError(401, 'UNAUTHENTICATED', 'Votre session a expiré. Reconnectez-vous pour continuer.'),
  notFound: (subject: string) => apiError(404, 'NOT_FOUND', `${subject} est introuvable.`),
  validation: (details: Details) =>
    apiError(
      422,
      'VALIDATION_ERROR',
      'Certains champs sont invalides. Corrigez-les puis réessayez.',
      details,
    ),
  badBody: () =>
    apiError(422, 'VALIDATION_ERROR', 'Le corps de la requête est illisible.', {
      body: 'JSON attendu.',
    }),
};

/** Latence simulée, désactivée dans les tests unitaires pour qu'ils restent rapides. */
export async function latency(ms: number): Promise<void> {
  if (import.meta.env.MODE !== 'test') await delay(ms);
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function paginate<T>(items: T[], url: URL): { items: T[]; total: number } {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  return { items: items.slice(offset, offset + limit), total: items.length };
}

export function strip<T extends { user_id: string }>(value: T): Omit<T, 'user_id'> {
  const { user_id: _ignored, ...rest } = value;
  return rest;
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export function publicUser(user: StoredUser): User {
  const { password: _ignored, ...rest } = user;
  return rest;
}

export function currentUser(cookies: Record<string, string>): StoredUser | null {
  const s = db();
  const candidates = [cookies[SESSION_COOKIE], s.cookieJar];
  for (const token of candidates) {
    if (!token) continue;
    const userId = s.sessions[token];
    const user = userId ? s.users.find((u) => u.id === userId) : undefined;
    if (user) return user;
  }
  return null;
}

export function openSession(userId: string): HeadersInit {
  const token = uuid();
  const s = db();
  s.sessions[token] = userId;
  s.cookieJar = token;
  return {
    'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`,
  };
}

export function closeSession(cookies: Record<string, string>): HeadersInit {
  const s = db();
  for (const token of [cookies[SESSION_COOKIE], s.cookieJar]) if (token) delete s.sessions[token];
  s.cookieJar = null;
  return { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` };
}

export interface AuthedInfo {
  request: Request;
  params: PathParams;
  cookies: Record<string, string>;
  user: StoredUser;
}

/** Enveloppe un handler pour exiger une session valide (sinon 401). */
export function authed(
  resolver: (info: AuthedInfo) => Response | Promise<Response>,
): HttpResponseResolver {
  return async ({ request, params, cookies }) => {
    const user = currentUser(cookies);
    if (!user) return errors.unauthenticated();
    const response = await resolver({ request, params, cookies, user });
    commit();
    return response;
  };
}

export function param(params: PathParams, key: string): string {
  const value = params[key];
  return Array.isArray(value) ? String(value[0]) : String(value ?? '');
}

// ---------------------------------------------------------------------------
// IA : réglages (Hublot n'héberge pas d'IA : chacun utilise sa clé Gemini)
// ---------------------------------------------------------------------------

export function aiOf(userId: string): StoredAi {
  const s = db();
  const ai = (s.ai[userId] ??= defaultAi());
  // Données simulées enregistrées avant la suppression de l'IA Hublot.
  if ((ai.provider as string) === 'hublot') ai.provider = 'own_key';
  return ai;
}

export function aiView(userId: string): AiSettings {
  const s = db();
  const ai = aiOf(userId);
  return {
    provider: ai.provider,
    has_own_key: ai.api_key !== null,
    key_last4: ai.api_key ? ai.api_key.slice(-4) : null,
    local_available: false,
    // Comme le backend : en mode démo, seule une personne sans clé est simulée.
    mock_mode: s.settings.mockMode && ai.api_key === null,
    auto_analysis: ai.auto_analysis ?? true,
  };
}

/** Vérifie qu'une route 🤖 peut appeler l'IA ; renvoie l'erreur sinon. */
export function consumeAi(userId: string): Response | null {
  const s = db();
  const ai = aiOf(userId);
  if (ai.api_key || s.settings.mockMode) return null;
  return apiError(
    409,
    'AI_NOT_CONFIGURED',
    'Ajoutez votre clé Gemini dans les paramètres pour utiliser Hublot AI. Elle se crée gratuitement dans Google AI Studio.',
  );
}

// ---------------------------------------------------------------------------
// Données de la personne connectée
// ---------------------------------------------------------------------------

export function ownedApplication(userId: string, id: string): Owned<Application> | undefined {
  return db().applications.find((a) => a.id === id && a.user_id === userId);
}
