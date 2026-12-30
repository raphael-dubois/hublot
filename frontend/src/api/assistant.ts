/**
 * Hublot AI, l'assistant de la colonne de droite : historique des conversations
 * (gardées sur le compte) et envoi d'une question, dont la réponse arrive en
 * flux (`text/event-stream`).
 *
 * Le flux est lu avec `fetch` et non `EventSource`, qui ne sait pas envoyer de
 * `POST`. Il annonce, dans l'ordre : `start` (la question enregistrée),
 * plusieurs `delta` (morceaux de réponse), puis `done` (la réponse enregistrée)
 * ou `error`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, openStream } from './client';
import { queryKeys } from './keys';
import type {
  AssistantConversation,
  AssistantConversationDetail,
  AssistantMessage,
  AssistantMessageInput,
  ErrorCode,
  Paginated,
} from './types';

export function useAssistantConversations(enabled = true) {
  return useQuery({
    queryKey: queryKeys.assistant.list,
    queryFn: ({ signal }) =>
      api.get<Paginated<AssistantConversation>>('/assistant/conversations', {
        signal,
        query: { limit: 50 },
      }),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useAssistantConversation(id: string | null) {
  return useQuery({
    queryKey: queryKeys.assistant.detail(id ?? 'none'),
    queryFn: ({ signal }) =>
      api.get<AssistantConversationDetail>(`/assistant/conversations/${id}`, { signal }),
    enabled: id !== null,
    retry: false,
  });
}

export function useDeleteAssistantConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/assistant/conversations/${id}`),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.assistant.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.assistant.list });
    },
  });
}

// ---------------------------------------------------------------------------
// Flux de réponse
// ---------------------------------------------------------------------------

export interface AssistantStreamHandlers {
  /** La question est enregistrée (et la conversation créée si besoin). */
  onStart?: (conversation: AssistantConversation, message: AssistantMessage) => void;
  /** Un morceau de réponse. */
  onDelta?: (text: string) => void;
}

/** Un événement SSE : son nom et ses données (déjà rassemblées). */
export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Découpe un tampon SSE en événements complets. Renvoie les événements et le
 * reste, incomplet, à garder pour la suite du flux. Les commentaires (`:`,
 * envoyés pour garder la connexion ouverte) sont ignorés.
 */
export function parseSseChunk(buffer: string): { events: SseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n?/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length > 0) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

const INTERRUPTED =
  "La réponse de Hublot AI s'est interrompue. Ce qui a été écrit est gardé dans l'historique ; réessayez dans un instant.";

function readData<T>(data: string): T {
  try {
    return JSON.parse(data) as T;
  } catch {
    throw new ApiError(0, 'INTERNAL', INTERRUPTED);
  }
}

/**
 * Pose une question à Hublot. Les morceaux de réponse arrivent par
 * `handlers.onDelta` ; la promesse se résout avec la réponse enregistrée.
 * Lève une `ApiError` (avant ou pendant le flux), ou une `AbortError` si
 * l'appelant annule.
 */
export async function sendAssistantMessage(
  input: AssistantMessageInput,
  handlers: AssistantStreamHandlers = {},
  signal?: AbortSignal,
): Promise<AssistantMessage> {
  const response = await openStream('/assistant/messages', input, signal);
  if (!response.body) throw new ApiError(0, 'INTERNAL', INTERRUPTED);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
        throw new ApiError(0, 'NETWORK_ERROR', INTERRUPTED);
      }
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      // En fin de flux, un dernier événement sans ligne vide est tout de même lu.
      const parsed = parseSseChunk(chunk.done ? `${buffer}\n\n` : buffer);
      buffer = parsed.rest;
      for (const { event, data } of parsed.events) {
        if (event === 'start') {
          const start = readData<{
            conversation: AssistantConversation;
            message: AssistantMessage;
          }>(data);
          handlers.onStart?.(start.conversation, start.message);
        } else if (event === 'delta') {
          handlers.onDelta?.(readData<{ text: string }>(data).text);
        } else if (event === 'done') {
          return readData<{ message: AssistantMessage }>(data).message;
        } else if (event === 'error') {
          const { error } = readData<{ error: { code: ErrorCode; message: string } }>(data);
          throw new ApiError(200, error.code, error.message);
        }
      }
      if (chunk.done) throw new ApiError(0, 'NETWORK_ERROR', INTERRUPTED);
    }
  } finally {
    reader.releaseLock();
  }
}
