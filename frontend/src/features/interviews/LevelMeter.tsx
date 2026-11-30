/**
 * Vumètre : barres qui suivent le niveau du micro sur les dernières
 * fractions de seconde. Animation par `requestAnimationFrame` sans rendu React.
 * Décoratif : l'état (« Claire vous écoute ») est annoncé par ailleurs.
 */
import { useEffect, useRef } from 'react';
import styles from './LevelMeter.module.css';

const BARS = 16;

interface LevelMeterProps {
  getLevel: () => number;
  active: boolean;
  tone?: 'light' | 'night';
}

export function LevelMeter({ getLevel, active, tone = 'night' }: LevelMeterProps) {
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const bars = barsRef.current;
    const paint = (levels: number[]) =>
      bars.forEach((bar, i) => {
        if (bar) bar.style.transform = `scaleY(${Math.max(0.08, levels[i] ?? 0).toFixed(3)})`;
      });
    if (!active) {
      paint([]);
      return undefined;
    }
    const history: number[] = new Array<number>(BARS).fill(0);
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last > 60) {
        history.shift();
        history.push(getLevel());
        paint(history);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, getLevel]);

  return (
    <div className={styles.meter} data-tone={tone} aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          ref={(element) => {
            barsRef.current[i] = element;
          }}
        />
      ))}
    </div>
  );
}
