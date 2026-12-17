/**
 * Le niveau sonore donné aux orbes du Studio : soit la valeur du curseur,
 * soit une voix simulée (enveloppe de parole réaliste). La fonction rendue est
 * stable : les orbes la lisent à chaque image sans être rendues de nouveau.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createSpeechEnvelope } from '../../motion/voice';

export function useStudioLevel(voice: boolean, manual: number): () => number {
  const [envelope] = useState(() => createSpeechEnvelope(7));
  const voiceRef = useRef(voice);
  const manualRef = useRef(manual);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    voiceRef.current = voice;
    manualRef.current = manual;
  }, [voice, manual]);

  return useCallback(() => {
    if (!voiceRef.current) return manualRef.current;
    const now = performance.now();
    startRef.current ??= now;
    return envelope((now - startRef.current) / 1000);
  }, [envelope]);
}
