/**
 * Jauge de score : le cadre du hublot se remplit en arc, de 0 à 100, et le
 * score s'affiche au centre (voix Spectral). Avec `animate`, l'arc se remplit
 * une fois au montage ; c'est le moment orchestré de l'écran des résultats.
 *
 * Révélation (`reveal`, avec `animate`) :
 * - `fill` : l'arc seul ;
 * - `count` : le nombre compte au rythme de l'arc (même durée, même courbe) ;
 * - `count-sparks` (par défaut) : le compteur, puis, pour un score d'au moins
 *   70, quelques traits Ciré jaillissent du bout de l'arc. Tout tient dans la
 *   même séquence : il n'y a pas de second moment orchestré.
 *
 * Le compteur suit l'animation CSS de l'arc (sa progression est lue à chaque
 * image) : une animation terminée d'avance (mouvement réduit, captures)
 * affiche aussitôt le score final. Les lecteurs d'écran n'entendent que
 * l'étiquette, jamais le décompte.
 */
import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import { easeTide } from '../motion/math';
import { SCORE_CELEBRATION, type ScoreReveal } from './motionVariants';
import styles from './ScoreRing.module.css';

interface ScoreRingProps {
  score: number;
  /** Largeur en pixels (la jauge est carrée). */
  size?: number;
  animate?: boolean;
  /** Manière de révéler le score quand `animate` est vrai. */
  reveal?: ScoreReveal;
  tone?: 'light' | 'night';
  /** Texte pour les lecteurs d'écran ; par défaut « Score : N sur 100 ». */
  label?: string;
}

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Directions des traits de l'éclat, autour de la normale au bout de l'arc (degrés). */
const TIP_RAYS = [-56, -28, 0, 28, 56] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Chemins des traits de l'éclat, qui partent du bout de l'arc vers l'extérieur. */
function tipRays(score: number): string[] {
  const angle = ((-90 + (360 * score) / 100) * Math.PI) / 180;
  const tipX = 60 + RADIUS * Math.cos(angle);
  const tipY = 60 + RADIUS * Math.sin(angle);
  return TIP_RAYS.map((offset, index) => {
    const direction = angle + (offset * Math.PI) / 180;
    const start = 8;
    const end = start + (index % 2 === 0 ? 7 : 5);
    const round = (value: number) => Math.round(value * 100) / 100;
    return `M${round(tipX + Math.cos(direction) * start)} ${round(tipY + Math.sin(direction) * start)}L${round(tipX + Math.cos(direction) * end)} ${round(tipY + Math.sin(direction) * end)}`;
  });
}

export function ScoreRing({
  score,
  size = 96,
  animate = false,
  reveal = 'count-sparks',
  tone = 'light',
  label,
}: ScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const offset = CIRCUMFERENCE * (1 - clamped / 100);
  const style = { '--circumference': CIRCUMFERENCE, '--offset': offset } as CSSProperties;
  const counting = animate && reveal !== 'fill';
  const celebrate = animate && reveal === 'count-sparks' && clamped >= SCORE_CELEBRATION;
  const valueRef = useRef<SVGTextElement>(null);
  const arcRef = useRef<SVGCircleElement>(null);

  // Le nombre est écrit directement : pendant le décompte, aucun rendu React par image.
  useLayoutEffect(() => {
    const value = valueRef.current;
    if (!value) return undefined;
    const final = String(clamped);
    value.textContent = final;
    const arc = arcRef.current;
    if (!counting || !arc || typeof arc.getAnimations !== 'function' || prefersReducedMotion()) {
      return undefined;
    }
    const animation = arc.getAnimations()[0];
    if (!animation || animation.playState === 'finished') return undefined;

    let frame = 0;
    const tick = () => {
      if (animation.playState === 'finished') {
        value.textContent = final;
        return;
      }
      const progress = animation.effect?.getComputedTiming().progress ?? 1;
      value.textContent = String(Math.round(clamped * easeTide(progress)));
      frame = requestAnimationFrame(tick);
    };
    tick();
    const settle = () => {
      cancelAnimationFrame(frame);
      value.textContent = final;
    };
    animation.finished.then(settle, settle);
    return () => cancelAnimationFrame(frame);
  }, [clamped, counting]);

  return (
    <svg
      className={styles.ring}
      data-tone={tone}
      data-animate={animate || undefined}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={label ?? `Score : ${clamped} sur 100`}
      style={style}
    >
      <circle className={styles.track} cx="60" cy="60" r={RADIUS} />
      <circle
        ref={arcRef}
        className={styles.arc}
        cx="60"
        cy="60"
        r={RADIUS}
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        transform="rotate(-90 60 60)"
      />
      {celebrate && (
        <g className={styles.sparks}>
          {tipRays(clamped).map((d) => (
            <path key={d} d={d} pathLength={1} />
          ))}
        </g>
      )}
      <text
        ref={valueRef}
        className={styles.value}
        x="60"
        y="60"
        textAnchor="middle"
        dominantBaseline="central"
      />
    </svg>
  );
}
