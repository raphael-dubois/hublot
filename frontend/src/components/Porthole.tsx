/**
 * Le hublot vivant, composant signature de Hublot (voir DESIGN.md, section 6).
 *
 * Un cercle cerclé, découpé par une ligne d'horizon. Ciel, mer et soleil
 * prennent les couleurs d'une « heure du jour » : chaque recruteur fictif est
 * une heure vue par le hublot, jamais le portrait d'une personne réelle.
 *
 * États animés :
 * - `speaking` : l'horizon ondule au rythme de la voix (niveau fourni par
 *   `getLevel`, ou onde synthétique si aucun niveau n'est disponible) ;
 * - `listening` : l'horizon se calme, des anneaux suivent le volume du micro ;
 * - `thinking` : le soleil glisse lentement le long de l'horizon ;
 * - `idle` : immobile.
 *
 * L'animation modifie directement les attributs SVG dans une boucle
 * `requestAnimationFrame` : aucun rendu React par image. Avec
 * `prefers-reduced-motion`, le hublot reste immobile ; l'état est alors porté
 * par le texte affiché à côté (géré par l'appelant, avec `aria-live`).
 */
import { type CSSProperties, useEffect, useId, useRef } from 'react';
import styles from './Porthole.module.css';
import { HOURS, type PortholeHour, type PortholeState } from './portholeHours';

export type { PortholeHour, PortholeState } from './portholeHours';

// Géométrie, en unités du viewBox (200 × 200).
const VIEW = 200;
const CENTER = 100;
const WINDOW_R = 84;
const RIM_R = 92;
const HORIZON_Y = 112;
const SUN_R = 15;
const RING_COUNT = 3;

/** Bord supérieur de la mer : une onde nulle aux bords pour rejoindre le cadre. */
function waveEdge(amplitude: number, phase: number): string {
  const left = CENTER - WINDOW_R - 4;
  const right = CENTER + WINDOW_R + 4;
  const steps = 40;
  let d = '';
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = left + (right - left) * t;
    const envelope = Math.sin(Math.PI * t);
    const wave = Math.sin(t * 9 + phase) * 0.68 + Math.sin(t * 17 - phase * 1.7) * 0.32;
    const y = HORIZON_Y + amplitude * envelope * wave;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

function seaPath(amplitude: number, phase: number): string {
  const left = CENTER - WINDOW_R - 4;
  const right = CENTER + WINDOW_R + 4;
  return `${waveEdge(amplitude, phase)}L${right} ${VIEW}L${left} ${VIEW}Z`;
}

/** Niveau de voix synthétique, quand aucune mesure n'est disponible. */
function syntheticLevel(seconds: number): number {
  const v =
    0.5 +
    0.3 * Math.sin(seconds * 7.3) * Math.sin(seconds * 2.1) +
    0.2 * Math.sin(seconds * 13.7 + 1.3);
  return Math.min(1, Math.max(0.15, v));
}

export interface PortholeProps {
  hour?: PortholeHour;
  state?: PortholeState;
  /** Lu à chaque image : niveau sonore entre 0 et 1 (voix du recruteur ou micro). */
  getLevel?: () => number;
  /** Cadre encre (fond clair) ou cadre nuit (salle d'entretien). */
  tone?: 'light' | 'night';
  /** Fait lever le soleil au montage (séquence d'ouverture de l'accueil). */
  sunrise?: boolean;
  /**
   * Hauteur du soleil (0 à 1) imposée par l'appelant, par exemple pour
   * figurer une progression ; le soleil glisse jusqu'à sa nouvelle position.
   */
  sunElevation?: number;
  /** Texte alternatif ; sans lui, le hublot est décoratif. */
  label?: string;
  className?: string;
}

export function Porthole({
  hour = 'morning',
  state = 'idle',
  getLevel,
  tone = 'light',
  sunrise = false,
  sunElevation,
  label,
  className,
}: PortholeProps) {
  const rawId = useId();
  const id = `porthole-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const palette = HOURS[hour];

  const seaRef = useRef<SVGPathElement>(null);
  const horizonRef = useRef<SVGPathElement>(null);
  const sunRef = useRef<SVGGElement>(null);
  const ringsRef = useRef<SVGGElement>(null);
  const getLevelRef = useRef(getLevel);

  useEffect(() => {
    getLevelRef.current = getLevel;
  }, [getLevel]);

  useEffect(() => {
    const sea = seaRef.current;
    const horizon = horizonRef.current;
    const sun = sunRef.current;
    const rings = ringsRef.current ? Array.from(ringsRef.current.children) : [];
    const reset = () => {
      sea?.setAttribute('d', seaPath(0, 0));
      horizon?.setAttribute('d', waveEdge(0, 0));
      sun?.setAttribute('transform', '');
      for (const ring of rings) ring.setAttribute('opacity', '0');
    };

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (state === 'idle' || reducedMotion) {
      reset();
      return undefined;
    }

    let frame = 0;
    let level = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const seconds = (now - start) / 1000;
      const measured = getLevelRef.current?.();
      const target =
        state === 'speaking'
          ? (measured ?? syntheticLevel(seconds))
          : state === 'listening'
            ? (measured ?? 0)
            : 0;
      // Lissage exponentiel : évite les à-coups d'une image à l'autre.
      level += (target - level) * 0.22;

      const amplitude =
        state === 'speaking' ? 3 + level * 11 : state === 'listening' ? level * 2 : 0.6;
      const phase = seconds * (state === 'speaking' ? 6 : 1.2);
      sea?.setAttribute('d', seaPath(amplitude, phase));
      horizon?.setAttribute('d', waveEdge(amplitude, phase));

      rings.forEach((ring, i) => {
        const radius = RIM_R + 10 + i * 8 + level * 10;
        const opacity =
          state === 'listening' ? Math.min(0.85, 0.12 + level * 1.4) * (1 - i * 0.28) : 0;
        ring.setAttribute('r', radius.toFixed(2));
        ring.setAttribute('opacity', opacity.toFixed(3));
      });

      if (state === 'thinking') {
        const dx = Math.sin(seconds * 0.8) * 16;
        const dy = Math.sin(seconds * 0.4) * 2;
        sun?.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
      } else {
        sun?.setAttribute('transform', '');
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      reset();
    };
  }, [state]);

  const sunX = CENTER + (palette.sunX - 0.5) * 120;
  const sunY = HORIZON_Y - 6 - palette.elevation * 56;
  const riseDistance = HORIZON_Y + SUN_R + 4 - sunY;
  // Décalage vertical quand l'appelant impose une hauteur de soleil.
  const elevationOffset =
    sunElevation === undefined
      ? 0
      : (palette.elevation - Math.min(1, Math.max(0, sunElevation))) * 56;

  return (
    <svg
      className={[styles.porthole, className].filter(Boolean).join(' ')}
      viewBox={`-20 -20 ${VIEW + 40} ${VIEW + 40}`}
      data-tone={tone}
      data-state={state}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <clipPath id={`${id}-window`}>
          <circle cx={CENTER} cy={CENTER} r={WINDOW_R} />
        </clipPath>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.skyTop} />
          <stop offset="1" stopColor={palette.skyHorizon} />
        </linearGradient>
        <linearGradient id={`${id}-sea`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.seaTop} />
          <stop offset="1" stopColor={palette.seaBottom} />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor={palette.sun} stopOpacity="0.65" />
          <stop offset="1" stopColor={palette.sun} stopOpacity="0" />
        </radialGradient>
      </defs>

      <g ref={ringsRef} className={styles.rings}>
        {Array.from({ length: RING_COUNT }, (_, i) => (
          <circle key={i} cx={CENTER} cy={CENTER} r={RIM_R + 10 + i * 8} opacity="0" />
        ))}
      </g>

      <g clipPath={`url(#${id}-window)`}>
        <rect x="0" y="0" width={VIEW} height={HORIZON_Y + 20} fill={`url(#${id}-sky)`} />
        <g
          className={sunrise ? styles.sunrise : undefined}
          style={sunrise ? ({ '--rise': `${riseDistance}px` } as CSSProperties) : undefined}
        >
          <g className={styles.elevation} style={{ transform: `translateY(${elevationOffset}px)` }}>
            <g ref={sunRef} className={styles.sun}>
              <circle cx={sunX} cy={sunY} r={SUN_R * 2.4} fill={`url(#${id}-glow)`} />
              <circle cx={sunX} cy={sunY} r={SUN_R} fill={palette.sun} />
            </g>
          </g>
        </g>
        <path ref={seaRef} d={seaPath(0, 0)} fill={`url(#${id}-sea)`} />
        <path ref={horizonRef} d={waveEdge(0, 0)} className={styles.horizon} />
      </g>

      <circle className={styles.bevel} cx={CENTER} cy={CENTER} r={WINDOW_R + 0.5} />
      <circle className={styles.rim} cx={CENTER} cy={CENTER} r={RIM_R} />
    </svg>
  );
}
