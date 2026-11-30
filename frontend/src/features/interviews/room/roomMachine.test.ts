/**
 * Tests de la machine à états de la salle d'entretien.
 */
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import type { AnswerPayload } from '../../../api/interviews';
import type { Turn } from '../../../api/types';
import { initialRoomState, type RoomState, roomReducer } from './roomMachine';

const turn = (index: number): Turn => ({
  index,
  question_text: `Question ${index}`,
  question_audio: null,
  answer_transcript: null,
  answer_mode: null,
  answer_duration_ms: null,
});

const voice: AnswerPayload = {
  kind: 'voice',
  blob: new Blob(['wav'], { type: 'audio/wav' }),
  durationMs: 4200,
};

function readyState(): RoomState {
  const started = roomReducer(initialRoomState(turn(0), 'voice', 0), { type: 'start' });
  return roomReducer(started, { type: 'questionEnded' });
}

describe('roomReducer', () => {
  it('waits for the question to end before letting the user answer', () => {
    const state = roomReducer(initialRoomState(turn(0), 'voice', 0), { type: 'start' });
    expect(state.phase).toBe('speaking');
    expect(roomReducer(state, { type: 'recordingStarted' }).phase).toBe('speaking');
    expect(roomReducer(state, { type: 'questionEnded' }).phase).toBe('ready');
  });

  it('offers a review step in easy mode, where the answer can be recorded again', () => {
    const recording = roomReducer(readyState(), { type: 'recordingStarted' });
    const review = roomReducer(recording, {
      type: 'recordingStopped',
      answer: voice,
      reviewable: true,
    });
    expect(review.phase).toBe('review');
    expect(review.pending).toBe(voice);

    const retried = roomReducer(review, { type: 'retry' });
    expect(retried.phase).toBe('ready');
    expect(retried.pending).toBeNull();
  });

  it('sends the answer right away outside easy mode', () => {
    const recording = roomReducer(readyState(), { type: 'recordingStarted' });
    expect(
      roomReducer(recording, { type: 'recordingStopped', answer: voice, reviewable: false }).phase,
    ).toBe('sending');
  });

  it('keeps the same answer after a failure so it can be sent again', () => {
    const sending = roomReducer(readyState(), { type: 'submit', answer: voice });
    const failed = roomReducer(sending, {
      type: 'failed',
      error: new ApiError(502, 'AI_PROVIDER_ERROR', 'Le service IA ne répond pas.'),
    });
    expect(failed.phase).toBe('failed');
    expect(failed.pending).toBe(voice);

    const resent = roomReducer(failed, { type: 'resend' });
    expect(resent.phase).toBe('sending');
    expect(resent.pending).toBe(voice);
    expect(resent.error).toBeNull();
  });

  it('moves to the next question, then to the deliberation after the last answer', () => {
    const sending = roomReducer(readyState(), {
      type: 'submit',
      answer: { kind: 'text', text: 'Bonjour.' },
    });
    const next = roomReducer(sending, {
      type: 'answered',
      result: { answered_turn: turn(0), next_turn: turn(1), is_last: false },
    });
    expect(next).toMatchObject({
      phase: 'speaking',
      turn: { index: 1 },
      pending: null,
      answered: 1,
    });

    const lastSending = roomReducer(roomReducer(next, { type: 'questionEnded' }), {
      type: 'submit',
      answer: { kind: 'text', text: 'Merci.' },
    });
    const done = roomReducer(lastSending, {
      type: 'answered',
      result: { answered_turn: turn(1), next_turn: null, is_last: true },
    });
    expect(done).toMatchObject({ phase: 'deliberating', answered: 2 });
  });

  it('switches to written answers and clears a failed voice answer', () => {
    const failed: RoomState = {
      ...readyState(),
      phase: 'failed',
      pending: voice,
      error: new ApiError(0, 'NETWORK_ERROR', 'x'),
    };
    const text = roomReducer(failed, { type: 'setMode', mode: 'text' });
    expect(text).toMatchObject({ phase: 'ready', mode: 'text', pending: null, error: null });
  });
});
