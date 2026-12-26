/**
 * La section des paramètres que la personne est en train de lire, pour le dire
 * dans le sommaire : la dernière dont le titre a passé le haut de l'écran (son premier cinquième).
 * En bas de page, la dernière section l'emporte, même trop courte pour monter.
 */
import { useEffect, useState } from 'react';

/** Part de l'écran, depuis le haut, où une section devient la section lue. */
const READING_LINE = 0.2;

export function currentSection(
  sections: readonly { id: string; top: number }[],
  viewportHeight: number,
  atEnd: boolean,
): string | null {
  const reached = sections.filter(({ top }) => top <= viewportHeight * READING_LINE);
  const last = atEnd ? sections.at(-1) : reached.at(-1);
  return (last ?? sections[0])?.id ?? null;
}

export function useCurrentSection(ids: readonly string[]): string | null {
  const [current, setCurrent] = useState<string | null>(ids[0] ?? null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const sections = ids.flatMap((id) => {
        const heading = document.getElementById(`settings-${id}`);
        return heading ? [{ id, top: heading.getBoundingClientRect().top }] : [];
      });
      const { scrollHeight } = document.documentElement;
      const scrolls = scrollHeight > window.innerHeight;
      const atEnd = scrolls && window.scrollY + window.innerHeight >= scrollHeight - 2;
      setCurrent(currentSection(sections, window.innerHeight, atEnd));
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(read);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [ids]);
  return current;
}
