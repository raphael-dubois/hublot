/**
 * Test du micro avant l'entretien : demande d'autorisation, puis niveau en
 * direct pour le vumètre. Le micro est libéré dès la fin du test.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { platform } from '../../../platform';
import { createAnalyser, readLevel } from './level';
import { MicrophoneError, openMicrophone } from './recorder';

export type MicrophoneStatus = 'idle' | 'requesting' | 'ready' | 'denied' | 'unavailable';

export function useMicrophoneTest() {
  const [status, setStatus] = useState<MicrophoneStatus>(
    platform.supportsVoiceCapture ? 'idle' : 'unavailable',
  );
  const resources = useRef<{
    stream: MediaStream;
    context: AudioContext;
    read: () => number;
  } | null>(null);

  const release = useCallback(() => {
    const current = resources.current;
    resources.current = null;
    current?.stream.getTracks().forEach((track) => track.stop());
    if (current && current.context.state !== 'closed') void current.context.close();
  }, []);

  const start = useCallback(async () => {
    setStatus('requesting');
    try {
      const stream = await openMicrophone();
      const context = new AudioContext();
      const { analyser, buffer } = createAnalyser(context);
      context.createMediaStreamSource(stream).connect(analyser);
      resources.current = { stream, context, read: () => readLevel(analyser, buffer) };
      setStatus('ready');
    } catch (error) {
      setStatus(
        error instanceof MicrophoneError && error.reason === 'denied' ? 'denied' : 'unavailable',
      );
    }
  }, []);

  const getLevel = useCallback(() => resources.current?.read() ?? 0, []);

  useEffect(() => release, [release]);

  return { status, start, stop: release, getLevel };
}
