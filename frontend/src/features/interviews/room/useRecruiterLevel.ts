/**
 * Le niveau sonore qui anime l'orbe du recruteur, lu à chaque image :
 * - quand il parle, le niveau mesuré sur l'audio du backend ; avec la synthèse
 *   vocale du navigateur (aucun signal accessible), une voix simulée
 *   réaliste, propre à chaque recruteur ;
 * - quand la personne répond, le niveau de son micro.
 */
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { createSpeechEnvelope } from '../../../motion/voice';
import type { PlaybackHandle } from '../audio/playback';
import type { AnswerRecorder } from '../audio/recorder';
import type { RoomPhase } from './roomMachine';

/** Niveau de la voix du recruteur : mesuré si possible, simulé sinon. */
export function recruiterVoiceLevel(
  playback: Pick<PlaybackHandle, 'getLevel' | 'levelSource'> | null,
  simulated: (seconds: number) => number,
  secondsSpeaking: number,
): number {
  if (!playback) return 0;
  return playback.levelSource === 'measured' ? playback.getLevel() : simulated(secondsSpeaking);
}

export function useRecruiterLevel(
  phase: RoomPhase,
  voiceSeed: number,
  playbackRef: RefObject<PlaybackHandle | null>,
  recorderRef: RefObject<AnswerRecorder | null>,
): () => number {
  const [envelope] = useState(() => createSpeechEnvelope(voiceSeed));
  const phaseRef = useRef(phase);
  const speakingSince = useRef(0);

  useEffect(() => {
    phaseRef.current = phase;
    if (phase === 'speaking') speakingSince.current = performance.now();
  }, [phase]);

  return useCallback(() => {
    if (phaseRef.current === 'speaking') {
      const seconds = (performance.now() - speakingSince.current) / 1000;
      return recruiterVoiceLevel(playbackRef.current, envelope, seconds);
    }
    if (phaseRef.current === 'recording') return recorderRef.current?.getLevel() ?? 0;
    return 0;
  }, [envelope, playbackRef, recorderRef]);
}
