import { describe, expect, it } from 'vitest';
import type { RoomPhase } from './roomMachine';
import { roomOrbView } from './roomOrb';

describe('roomOrbView', () => {
  it('follows the real course of the interview', () => {
    const states: Record<RoomPhase, string> = {
      intro: 'idle',
      speaking: 'speaking',
      ready: 'idle',
      recording: 'listening',
      review: 'idle',
      sending: 'thinking',
      failed: 'error',
      deliberating: 'thinking',
    };
    for (const [phase, state] of Object.entries(states))
      expect(roomOrbView({ phase: phase as RoomPhase }).state).toBe(state);
  });

  it('labels the turns, in a few words', () => {
    expect(roomOrbView({ phase: 'speaking' }).caption).toBeNull();
    expect(roomOrbView({ phase: 'ready' }).caption).toBe('À vous');
    expect(roomOrbView({ phase: 'recording' }).caption).toBe('Micro ouvert');
    expect(roomOrbView({ phase: 'sending' }).caption).toBe('Lecture de votre réponse');
  });

  it('ends on a check mark once the results are ready, or on an error', () => {
    expect(roomOrbView({ phase: 'deliberating' })).toEqual({
      state: 'thinking',
      caption: 'Bilan en préparation',
    });
    expect(roomOrbView({ phase: 'deliberating', finished: true })).toEqual({
      state: 'done',
      caption: 'Bilan prêt',
    });
    expect(roomOrbView({ phase: 'deliberating', finishFailed: true }).state).toBe('error');
  });
});
