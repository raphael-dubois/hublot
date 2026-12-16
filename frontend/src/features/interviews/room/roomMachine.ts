/**
 * Machine à états de la salle d'entretien (fonction pure, testée).
 *
 *   intro → speaking → ready → recording → (review en difficulté « easy ») → sending
 *     ↑                   ↑ mode écrit : ready → sending                         │
 *     └──────────── question suivante ←── answered ←──────────────────────────────┘
 *   sending → failed (réponse gardée en mémoire) → resend → sending
 *   dernière réponse ou arrêt → deliberating
 *
 * La réponse en attente (`pending`) n'est effacée qu'après un envoi réussi :
 * en cas d'erreur réseau ou d'erreur IA (`503`), on peut renvoyer exactement la même.
 */
import type { ApiError } from '../../../api/client';
import type { AnswerPayload } from '../../../api/interviews';
import type { AnswerResult, Turn } from '../../../api/types';

export type AnswerMode = 'voice' | 'text';

export type RoomPhase =
  'intro' | 'speaking' | 'ready' | 'recording' | 'review' | 'sending' | 'failed' | 'deliberating';

export interface RoomState {
  phase: RoomPhase;
  turn: Turn;
  mode: AnswerMode;
  pending: AnswerPayload | null;
  error: ApiError | null;
  /** Nombre de réponses déjà acceptées par le serveur. */
  answered: number;
}

export type RoomAction =
  | { type: 'start' }
  | { type: 'questionEnded' }
  | { type: 'replay' }
  | { type: 'recordingStarted' }
  | { type: 'recordingStopped'; answer: AnswerPayload; reviewable: boolean }
  | { type: 'retry' }
  | { type: 'submit'; answer?: AnswerPayload }
  | { type: 'answered'; result: AnswerResult }
  | { type: 'failed'; error: ApiError }
  | { type: 'resend' }
  | { type: 'setMode'; mode: AnswerMode }
  | { type: 'finish' };

export function initialRoomState(turn: Turn, mode: AnswerMode, answered: number): RoomState {
  return { phase: 'intro', turn, mode, pending: null, error: null, answered };
}

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  switch (action.type) {
    case 'start':
      return state.phase === 'intro' ? { ...state, phase: 'speaking' } : state;
    case 'questionEnded':
      return state.phase === 'speaking' ? { ...state, phase: 'ready' } : state;
    case 'replay':
      return state.phase === 'ready' ? { ...state, phase: 'speaking' } : state;
    case 'recordingStarted':
      return state.phase === 'ready'
        ? { ...state, phase: 'recording', mode: 'voice', error: null }
        : state;
    case 'recordingStopped':
      if (state.phase !== 'recording') return state;
      return { ...state, phase: action.reviewable ? 'review' : 'sending', pending: action.answer };
    case 'retry':
      return state.phase === 'review' ? { ...state, phase: 'ready', pending: null } : state;
    case 'submit': {
      const answer = action.answer ?? state.pending;
      if (!answer || !['ready', 'review', 'recording'].includes(state.phase)) return state;
      return { ...state, phase: 'sending', pending: answer, error: null };
    }
    case 'answered':
      if (state.phase !== 'sending') return state;
      return action.result.next_turn
        ? {
            ...state,
            phase: 'speaking',
            turn: action.result.next_turn,
            pending: null,
            error: null,
            answered: state.answered + 1,
          }
        : {
            ...state,
            phase: 'deliberating',
            pending: null,
            error: null,
            answered: state.answered + 1,
          };
    case 'failed':
      return state.phase === 'sending' ? { ...state, phase: 'failed', error: action.error } : state;
    case 'resend':
      return state.phase === 'failed' && state.pending
        ? { ...state, phase: 'sending', error: null }
        : state;
    case 'setMode':
      if (
        state.phase === 'sending' ||
        state.phase === 'deliberating' ||
        state.phase === 'recording'
      )
        return state;
      return {
        ...state,
        mode: action.mode,
        phase: state.phase === 'intro' ? 'intro' : 'ready',
        pending: null,
        error: null,
      };
    case 'finish':
      return { ...state, phase: 'deliberating' };
  }
}
