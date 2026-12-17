/**
 * État de la conversation avec Hublot : conversation ouverte (gardée sur le
 * compte), question en cours, réponse qui s'écrit, et l'état de l'orbe qui
 * l'accompagne.
 *
 * Pendant le flux, la question et le début de réponse vivent ici ; dès la
 * réponse enregistrée, ils rejoignent le cache de la conversation.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sendAssistantMessage, useAssistantConversation } from '../../api/assistant';
import { isApiError } from '../../api/client';
import { queryKeys } from '../../api/keys';
import type {
  AssistantConversationDetail,
  AssistantMessage,
  AssistantPageRef,
} from '../../api/types';
import type { OrbState } from '../../components/Orb';
import { readConversationId, writeConversationId } from './storage';

/** Où en est l'échange : l'orbe et l'annonce en texte en découlent. */
export type ChatPhase = 'idle' | 'thinking' | 'speaking' | 'done' | 'error';

/** Durée de la coche de réussite avant le retour au repos. */
const DONE_HOLD_MS = 1800;

export interface PendingExchange {
  question: string;
  answer: string;
}

const ORB_STATE: Record<ChatPhase, OrbState> = {
  idle: 'idle',
  thinking: 'thinking',
  speaking: 'speaking',
  done: 'done',
  error: 'error',
};

/**
 * Niveau de « voix » de l'orbe pendant que la réponse s'écrit : chaque
 * morceau le fait monter selon sa longueur, puis il retombe doucement.
 */
function useTextLevel() {
  const state = useRef({ level: 0, at: 0 });
  const bump = useCallback((text: string) => {
    const now = performance.now();
    const current = state.current;
    const decayed = current.level * Math.exp(-(now - current.at) / 260);
    current.level = Math.min(1, decayed + 0.25 + Math.min(text.length, 40) / 80);
    current.at = now;
  }, []);
  const getLevel = useCallback(() => {
    const current = state.current;
    return current.level * Math.exp(-(performance.now() - current.at) / 260);
  }, []);
  return { bump, getLevel };
}

export function useAssistantChat(page: AssistantPageRef) {
  const queryClient = useQueryClient();
  const [storedId, setConversationIdState] = useState<string | null>(readConversationId);
  const [pending, setPending] = useState<PendingExchange | null>(null);
  const [phase, setPhase] = useState<ChatPhase>('idle');
  const [error, setError] = useState<unknown>(null);
  const abort = useRef<AbortController | null>(null);
  const { bump, getLevel } = useTextLevel();

  const setConversationId = useCallback((id: string | null) => {
    setConversationIdState(id);
    writeConversationId(id);
  }, []);

  const detail = useAssistantConversation(storedId);
  // Une conversation supprimée (ou d'un autre compte sur ce navigateur) :
  // on repart d'une page blanche, et le navigateur l'oublie.
  const lost = isApiError(detail.error, 'NOT_FOUND');
  const conversationId = lost ? null : storedId;
  useEffect(() => {
    if (lost) writeConversationId(null);
  }, [lost]);

  // La coche de réussite reste un instant, puis l'orbe se repose.
  useEffect(() => {
    if (phase !== 'done') return;
    const timer = window.setTimeout(() => setPhase('idle'), DONE_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => () => abort.current?.abort(), []);

  const busy = phase === 'thinking' || phase === 'speaking';

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || abort.current) return;
      const controller = new AbortController();
      abort.current = controller;
      const previousId = conversationId;
      // Rempli par l'événement `start` (les rappels échappent à l'analyse de flux).
      const started: { id: string | null; question: AssistantMessage | null } = {
        id: null,
        question: null,
      };
      setError(null);
      setPending({ question: text, answer: '' });
      setPhase('thinking');
      try {
        const answer = await sendAssistantMessage(
          { conversation_id: previousId ?? undefined, text, page },
          {
            onStart: (conversation, message) => {
              started.id = conversation.id;
              started.question = message;
              if (conversation.id !== previousId) setConversationId(conversation.id);
              if (!previousId) {
                queryClient.setQueryData<AssistantConversationDetail>(
                  queryKeys.assistant.detail(conversation.id),
                  { ...conversation, messages: [] },
                );
              }
            },
            onDelta: (piece) => {
              bump(piece);
              setPhase('speaking');
              setPending((current) =>
                current ? { ...current, answer: current.answer + piece } : current,
              );
            },
          },
          controller.signal,
        );
        const id = answer.conversation_id;
        const asked = started.question;
        queryClient.setQueryData<AssistantConversationDetail>(
          queryKeys.assistant.detail(id),
          (old) =>
            old
              ? {
                  ...old,
                  updated_at: answer.created_at,
                  messages: [...old.messages, ...(asked ? [asked] : []), answer],
                }
              : old,
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.assistant.detail(id) });
        setPending(null);
        setPhase('done');
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        // Le serveur retire la question restée sans réponse (et la conversation
        // si elle venait de naître) : l'écran revient où il en était.
        if (started.id && !previousId) {
          queryClient.removeQueries({ queryKey: queryKeys.assistant.detail(started.id) });
          setConversationId(null);
        }
        setError(cause);
        setPhase('error');
      } finally {
        if (abort.current === controller) abort.current = null;
        void queryClient.invalidateQueries({ queryKey: queryKeys.assistant.list });
      }
    },
    [bump, conversationId, page, queryClient, setConversationId],
  );

  const retry = useCallback(() => {
    if (pending) void send(pending.question);
  }, [pending, send]);

  /** Met de côté la question restée sans réponse. */
  const dismissError = useCallback(() => {
    setPending(null);
    setError(null);
    setPhase('idle');
  }, []);

  const open = useCallback(
    (id: string | null) => {
      if (abort.current) return;
      setPending(null);
      setError(null);
      setPhase('idle');
      setConversationId(id);
    },
    [setConversationId],
  );

  return {
    conversationId,
    conversation: detail.data ?? null,
    loading: detail.isPending && conversationId !== null,
    messages: detail.data?.messages ?? [],
    pending,
    phase,
    busy,
    error,
    orbState: ORB_STATE[phase],
    getLevel,
    send,
    retry,
    dismissError,
    open,
  };
}

export type AssistantChat = ReturnType<typeof useAssistantChat>;
