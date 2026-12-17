/**
 * Pour les aperçus du Studio : un texte qui arrive mot à mot, puis recommence
 * après une pause, sans fin. Chaque mot donne une impulsion au niveau de
 * l'orbe, comme dans `useAssistantChat`. Mouvement réduit : le texte entier.
 */
import { useCallback, useEffect, useState } from 'react';
import { textPulse } from '../../../assistant/useAssistantChat';
import { createPulseLevel } from '../../../../motion/pulse';
import { usePrefersReducedMotion } from '../../../../motion/usePrefersReducedMotion';

const WORD_MS = 90;
const PAUSE_MS = 1800;

const now = () => performance.now() / 1000;

export function useLoopingStream(text: string) {
  const reducedMotion = usePrefersReducedMotion();
  const [count, setCount] = useState(0);
  const [level] = useState(() => createPulseLevel(0.26));
  const words = text.match(/\S+\s*/g) ?? [];
  const total = words.length;

  useEffect(() => {
    if (reducedMotion) return undefined;
    let shown = 0;
    let timer = 0;
    const step = () => {
      shown = shown >= total ? 0 : shown + 1;
      setCount(shown);
      if (shown > 0) level.pulse(now(), textPulse('un mot'));
      timer = window.setTimeout(step, shown >= total ? PAUSE_MS : WORD_MS);
    };
    timer = window.setTimeout(step, WORD_MS);
    return () => window.clearTimeout(timer);
  }, [level, reducedMotion, total]);

  const getLevel = useCallback(() => level.value(now()), [level]);
  const shownCount = reducedMotion ? total : count;
  return {
    text: words.slice(0, shownCount).join('').trimEnd(),
    streaming: shownCount < total,
    getLevel,
  };
}
