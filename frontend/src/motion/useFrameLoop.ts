/**
 * Une boucle `requestAnimationFrame` par élément animé, qui ne tourne que
 * lorsqu'elle sert : elle s'arrête quand l'élément sort de l'écran
 * (IntersectionObserver) ou quand l'onglet est caché, et reprend sans saut
 * (l'écart entre deux images est plafonné).
 */
import { type RefObject, useEffect, useRef } from 'react';

/** Écart maximal entre deux images, en secondes : au-delà, on considère une pause. */
export const MAX_FRAME_DELTA = 0.05;

/**
 * Appelle `onFrame(dt)` à chaque image (dt en secondes) tant que `enabled` est
 * vrai, que l'élément de `targetRef` est visible et que l'onglet est affiché.
 */
export function useFrameLoop(
  targetRef: RefObject<Element | null>,
  onFrame: (dt: number) => void,
  enabled = true,
): void {
  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    const target = targetRef.current;
    if (!enabled || !target) return undefined;

    let frame = 0;
    let last: number | null = null;
    // Sans IntersectionObserver (tests), l'élément est réputé visible ; sinon on
    // attend son premier signal, pour qu'une orbe montée hors écran ne calcule rien.
    let onScreen = typeof IntersectionObserver !== 'function';
    let pageVisible = document.visibilityState !== 'hidden';

    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(MAX_FRAME_DELTA, Math.max(0, (now - last) / 1000));
      last = now;
      onFrameRef.current(dt);
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      const shouldRun = onScreen && pageVisible;
      if (shouldRun && frame === 0) {
        last = null;
        frame = requestAnimationFrame(tick);
      } else if (!shouldRun && frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            onScreen = entries.some((entry) => entry.isIntersecting);
            update();
          })
        : null;
    observer?.observe(target);
    const onVisibility = () => {
      pageVisible = document.visibilityState !== 'hidden';
      update();
    };
    document.addEventListener('visibilitychange', onVisibility);
    update();

    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(frame);
      frame = 0;
    };
  }, [enabled, targetRef]);
}
