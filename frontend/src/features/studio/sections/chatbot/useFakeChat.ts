/**
 * Un faux `useAssistantChat` pour le Studio : même forme (`AssistantChat`),
 * même rythme (réflexion jusqu'au premier mot, réponse mot à mot, coche
 * pendant 1,8 s, puis repos), mais des réponses écrites d'avance et aucun
 * appel réseau. On peut faire échouer la prochaine réponse.
 *
 * `useStillChat` fige un échange dans une phase, pour les aperçus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../../api/client';
import type { AssistantMessage } from '../../../../api/types';
import type { OrbState } from '../../../../components/Orb';
import type {
  AssistantChat,
  ChatPhase,
  PendingExchange,
} from '../../../assistant/useAssistantChat';
import { textPulse } from '../../../assistant/useAssistantChat';
import { createPulseLevel } from '../../../../motion/pulse';
import { fakeReply } from './fakeAssistant';

const THINKING_MS = 1500;
const WORD_MS = 70;
const DONE_HOLD_MS = 1800;

const ORB_STATE: Record<ChatPhase, OrbState> = {
  idle: 'idle',
  thinking: 'thinking',
  speaking: 'speaking',
  done: 'done',
  error: 'error',
};

const FAILURE = new ApiError(502, 'AI_PROVIDER_ERROR', 'Gemini ne répond pas pour le moment.');

let counter = 0;

/** Un message au format de l'API. */
export function fakeMessage(role: AssistantMessage['role'], content: string): AssistantMessage {
  counter += 1;
  return {
    id: `studio-${counter}`,
    conversation_id: 'studio',
    role,
    content,
    page: null,
    created_at: '2026-12-17T09:00:00Z',
  };
}

const now = () => performance.now() / 1000;

interface ChatShape {
  messages: AssistantMessage[];
  pending: PendingExchange | null;
  phase: ChatPhase;
  error: unknown;
}

function chatFrom(
  shape: ChatShape,
  getLevel: () => number,
  actions: Pick<AssistantChat, 'send' | 'retry' | 'dismissError' | 'open'>,
): AssistantChat {
  return {
    conversationId: shape.messages.length > 0 || shape.pending ? 'studio' : null,
    conversation: null,
    loading: false,
    messages: shape.messages,
    pending: shape.pending,
    phase: shape.phase,
    busy: shape.phase === 'thinking' || shape.phase === 'speaking',
    error: shape.error,
    orbState: ORB_STATE[shape.phase],
    getLevel,
    ...actions,
  };
}

export function useFakeChat() {
  const [shape, setShape] = useState<ChatShape>({
    messages: [],
    pending: null,
    phase: 'idle',
    error: null,
  });
  const [failNext, setFailNext] = useState(false);
  const [level] = useState(() => createPulseLevel(0.26));
  const timers = useRef<number[]>([]);
  const failRef = useRef(failNext);

  useEffect(() => {
    failRef.current = failNext;
  }, [failNext]);

  const clear = useCallback(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
  }, []);
  useEffect(() => clear, [clear]);

  const later = useCallback((callback: () => void, ms: number) => {
    timers.current.push(window.setTimeout(callback, ms));
  }, []);

  const send = useCallback(
    (raw: string) => {
      const question = raw.trim();
      if (!question) return Promise.resolve();
      clear();
      setShape((current) => ({
        ...current,
        pending: { question, answer: '' },
        phase: 'thinking',
        error: null,
      }));
      const words = fakeReply(question).match(/\S+\s*/g) ?? [];
      const failAt = failRef.current ? Math.floor(words.length * 0.4) : -1;
      setFailNext(false);
      words.forEach((word, index) => {
        later(
          () => {
            if (index === failAt) {
              clear();
              setShape((current) => ({ ...current, phase: 'error', error: FAILURE }));
              return;
            }
            level.pulse(now(), textPulse(word));
            setShape((current) => {
              if (!current.pending) return current;
              const answer = current.pending.answer + word;
              if (index < words.length - 1) {
                return { ...current, phase: 'speaking', pending: { question, answer } };
              }
              return {
                ...current,
                phase: 'done',
                pending: null,
                messages: [
                  ...current.messages,
                  fakeMessage('user', question),
                  fakeMessage('assistant', answer.trimEnd()),
                ],
              };
            });
            if (index === words.length - 1) {
              later(() => setShape((current) => ({ ...current, phase: 'idle' })), DONE_HOLD_MS);
            }
          },
          THINKING_MS + WORD_MS * index + (index % 3) * 18,
        );
      });
      return Promise.resolve();
    },
    [clear, later, level],
  );

  const retry = useCallback(() => {
    if (shape.pending) void send(shape.pending.question);
  }, [send, shape.pending]);

  const dismissError = useCallback(() => {
    clear();
    setShape((current) => ({ ...current, pending: null, error: null, phase: 'idle' }));
  }, [clear]);

  const open = useCallback(
    (_id: string | null) => {
      clear();
      setShape({ messages: [], pending: null, phase: 'idle', error: null });
    },
    [clear],
  );

  const getLevel = useCallback(() => level.value(now()), [level]);
  const chat: AssistantChat = {
    conversationId: shape.messages.length > 0 || shape.pending ? 'studio' : null,
    conversation: null,
    loading: false,
    messages: shape.messages,
    pending: shape.pending,
    phase: shape.phase,
    busy: shape.phase === 'thinking' || shape.phase === 'speaking',
    error: shape.error,
    orbState: ORB_STATE[shape.phase],
    getLevel,
    send,
    retry,
    dismissError,
    open,
  };
  return { chat, failNext, setFailNext };
}

const noop = () => undefined;
const noopSend = () => Promise.resolve();

/** Un échange figé dans une phase, pour les aperçus côte à côte. */
export function stillChat(
  phase: ChatPhase,
  shape: Partial<ChatShape>,
  getLevel: () => number = () => 0.4,
): AssistantChat {
  return chatFrom({ messages: [], pending: null, error: null, ...shape, phase }, getLevel, {
    send: noopSend,
    retry: noop,
    dismissError: noop,
    open: noop,
  });
}
