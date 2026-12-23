/**
 * Client HTTP typé de l'API Hublot.
 *
 * - Appelle toujours des URL relatives `/api/...` : en développement, le proxy
 *   Vite les redirige vers le backend ; le navigateur ne voit qu'une origine,
 *   et le cookie de session `hublot_session` circule sans configuration.
 * - Toute réponse non 2xx devient une `ApiError { status, code, message, details }`.
 * - Une session expirée (401 hors connexion) déclenche le gestionnaire enregistré
 *   par l'application, qui vide le cache et renvoie vers `/login`.
 */
import type { ApiErrorBody, ErrorCode } from './types';

/** Code ajouté côté client quand le serveur est injoignable (pas de réponse HTTP). */
export type ClientErrorCode = ErrorCode | 'NETWORK_ERROR';

const API_PREFIX = '/api';

/** Messages de secours, affichés quand le serveur ne fournit pas de corps d'erreur. */
const FALLBACK_MESSAGES = {
  network: 'Impossible de joindre le serveur Hublot. Vérifiez votre connexion, puis réessayez.',
  unexpected: 'Le serveur a renvoyé une réponse inattendue. Réessayez dans un instant.',
  rateLimited: 'Trop de tentatives en peu de temps. Patientez une minute, puis réessayez.',
} as const;

/** Erreur normalisée renvoyée par toutes les fonctions du client. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode;
  readonly details: Record<string, string> | null;

  constructor(
    status: number,
    code: ClientErrorCode,
    message: string,
    details: Record<string, string> | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Vrai pour une erreur de validation dont les détails visent des champs. */
  get isValidation(): boolean {
    return this.code === 'VALIDATION_ERROR';
  }
}

/** Vrai si `error` est une `ApiError` portant le code donné. */
export function isApiError(error: unknown, code?: ClientErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const inner = value.error;
  return (
    typeof inner === 'object' &&
    inner !== null &&
    typeof (inner as { code?: unknown }).code === 'string' &&
    typeof (inner as { message?: unknown }).message === 'string'
  );
}

/**
 * Convertit une réponse HTTP en échec en `ApiError`. Le corps du contrat
 * (`{ error: { code, message, details } }`) est utilisé quand il est présent ;
 * sinon on construit une erreur cohérente à partir du statut.
 */
export async function parseApiError(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (isErrorBody(body)) {
    const { code, message, details } = body.error;
    const safeDetails =
      details && typeof details === 'object' && !Array.isArray(details) ? details : null;
    return new ApiError(response.status, code, message, safeDetails);
  }
  const code = codeFromStatus(response.status);
  // Un 429 peut venir de Cloudflare, avec sa propre page HTML.
  const message =
    code === 'RATE_LIMITED' ? FALLBACK_MESSAGES.rateLimited : FALLBACK_MESSAGES.unexpected;
  return new ApiError(response.status, code, message);
}

/** Code d'erreur déduit du statut HTTP quand le corps est absent ou illisible. */
function codeFromStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'UNAUTHENTICATED';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA';
    case 422:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMITED';
    // 503 : statut actuel de l'erreur IA ; 502 : ancien statut, et page d'un
    // proxy quand l'API ne répond pas.
    case 502:
    case 503:
      return 'AI_PROVIDER_ERROR';
    default:
      return 'INTERNAL';
  }
}

type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  /** Corps JSON (sérialisé automatiquement). */
  json?: unknown;
  /** Corps multipart (le navigateur fixe lui-même l'en-tête `Content-Type`). */
  form?: FormData;
  /** Paramètres de requête ; les valeurs vides sont ignorées. */
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  /** Ne pas déclencher la redirection globale sur 401 (connexion, `GET /auth/me`). */
  skipSessionGuard?: boolean;
}

type UnauthenticatedHandler = () => void;
let unauthenticatedHandler: UnauthenticatedHandler | null = null;

/** Enregistre le gestionnaire appelé quand une session expire en cours d'usage. */
export function onSessionExpired(handler: UnauthenticatedHandler | null): void {
  unauthenticatedHandler = handler;
}

/** Construit l'URL relative `/api/...` avec ses paramètres de requête. */
export function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.set(key, String(value));
    }
  }
  const search = params.toString();
  return `${API_PREFIX}${path}${search ? `?${search}` : ''}`;
}

/** Envoie une requête et renvoie le corps JSON typé (ou `undefined` pour un 204). */
export async function request<T>(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', FALLBACK_MESSAGES.network);
  }

  if (!response.ok) {
    const error = await parseApiError(response);
    if (error.status === 401 && !options.skipSessionGuard) unauthenticatedHandler?.();
    throw error;
  }
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(response.status, 'INTERNAL', FALLBACK_MESSAGES.unexpected);
  }
}

/** Fichier téléchargé : son contenu et le nom proposé par le serveur. */
export interface DownloadedFile {
  blob: Blob;
  filename: string;
}

/** Nom de fichier de l'en-tête `Content-Disposition`, ou la valeur par défaut. */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  const match = header ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header) : null;
  return match?.[1] ? decodeURIComponent(match[1]) : fallback;
}

/** Télécharge un fichier (export RGPD) ; les erreurs suivent le même format que `request`. */
export async function download(path: string, fallbackName: string): Promise<DownloadedFile> {
  let response: Response;
  try {
    response = await fetch(buildUrl(path), { credentials: 'include' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', FALLBACK_MESSAGES.network);
  }
  if (!response.ok) {
    const error = await parseApiError(response);
    if (error.status === 401) unauthenticatedHandler?.();
    throw error;
  }
  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(response.headers.get('Content-Disposition'), fallbackName),
  };
}

/**
 * Envoie un `POST` JSON et renvoie la réponse en flux (`text/event-stream`)
 * sans la lire : l'appelant consomme `response.body`. Les erreurs avant le
 * flux suivent le même format que `request`.
 */
export async function openStream(
  path: string,
  json: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
      credentials: 'include',
      signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', FALLBACK_MESSAGES.network);
  }
  if (!response.ok) {
    const error = await parseApiError(response);
    if (error.status === 401) unauthenticatedHandler?.();
    throw error;
  }
  return response;
}

/** Raccourcis par méthode HTTP. */
export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'json' | 'form'>) =>
    request<T>('GET', path, options),
  post: <T>(path: string, json?: unknown, options?: Omit<RequestOptions, 'json'>) =>
    request<T>('POST', path, { ...options, json }),
  put: <T>(path: string, json: unknown, options?: Omit<RequestOptions, 'json'>) =>
    request<T>('PUT', path, { ...options, json }),
  patch: <T>(path: string, json: unknown, options?: Omit<RequestOptions, 'json'>) =>
    request<T>('PATCH', path, { ...options, json }),
  delete: <T = void>(path: string, json?: unknown, options?: Omit<RequestOptions, 'json'>) =>
    request<T>('DELETE', path, { ...options, json }),
  postForm: <T>(path: string, form: FormData, options?: Omit<RequestOptions, 'form' | 'json'>) =>
    request<T>('POST', path, { ...options, form }),
};
