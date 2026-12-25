/**
 * L'orbe, le compagnon animé de Hublot : « L'Aube » (voir DESIGN.md, section 6).
 * Un cadre rond fin comme un cheveu, posé sur l'eau ; un petit soleil à
 * l'horizon et son reflet ; une lumière dorée qui court le long du cadre. Le
 * soleil monte avec la voix, l'horizon suit le micro, la lumière fait le tour
 * du cadre pendant la réflexion, puis le cadre se ferme sur une coche.
 *
 * - Une seule boucle d'animation par orbe, arrêtée hors écran et onglet caché.
 * - Aucun rendu React par image : les attributs SVG sont écrits directement.
 * - Le niveau sonore est lu à chaque image par `getLevel` (pas une prop qui
 *   changerait 60 fois par seconde).
 * - Mouvement réduit : une pose fixe et lisible par état, sans animation.
 * - Décorative (`aria-hidden`) : l'appelant annonce l'état en texte, dans une
 *   région `aria-live`, comme pour `Porthole`.
 *
 * Couleurs : variables CSS `--orb-line` (cadre, eau, coche), `--orb-sun`
 * (soleil, reflet, lumière) et `--orb-warn` (soleil de l'erreur), réglées par
 * `tone` et surchargeables par l'appelant.
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { OrbEngine, stillPose } from '../motion/orb/engine';
import { type OrbFit, orbDetail, orbViewBox } from '../motion/orb/geometry';
import { drawPose, type OrbDrawing } from '../motion/orb/render';
import type { OrbMood, OrbState } from '../motion/orb/types';
import { getOrbVariant } from '../motion/orb/variants';
import { useFrameLoop } from '../motion/useFrameLoop';
import { usePrefersReducedMotion } from '../motion/usePrefersReducedMotion';
import { followLevel } from '../motion/voice';
import styles from './Orb.module.css';

export type { OrbState } from '../motion/orb/types';

export interface OrbProps {
  /** Un état de l'échange, ou une humeur de l'orbe repliée (`folded`, `awake`, `ready`). */
  state?: OrbState | OrbMood;
  /** Tempérament : `hublot`, `hello`, ou l'heure d'un recruteur (`morning`…). */
  variant?: string;
  /** `night` : salle d'entretien (fond Nuit) ; `day` : la coque, claire ou sombre. */
  tone?: 'night' | 'day';
  /** Taille en pixels. */
  size?: number;
  /** `tight` : le cadre remplit la boîte ; `stage` : de l'air autour. */
  fit?: OrbFit;
  /** Lu à chaque image : niveau sonore entre 0 et 1 (voix de l'orbe ou micro). */
  getLevel?: () => number;
  className?: string;
  style?: CSSProperties;
}

/** Écrit un attribut seulement s'il a changé depuis la dernière image. */
function createPainter(svg: SVGSVGElement) {
  const parts = new Map<string, Element | null>();
  const written = new Map<string, string>();
  return (part: string, attribute: string, value: string | number) => {
    const key = `${part} ${attribute}`;
    const text = typeof value === 'number' ? String(Math.round(value * 100) / 100) : value;
    if (written.get(key) === text) return;
    written.set(key, text);
    let element = parts.get(part);
    if (element === undefined) {
      element = svg.querySelector(`[data-part="${part}"]`);
      parts.set(part, element);
    }
    element?.setAttribute(attribute, text);
  };
}

function paint(write: ReturnType<typeof createPainter>, drawing: OrbDrawing) {
  const { light, sun } = drawing;
  write('light', 'cx', light.x);
  write('light', 'cy', light.y);
  write('light', 'r', light.reach);
  write('light-halo', 'cx', light.x);
  write('light-halo', 'cy', light.y);
  write('light-halo', 'opacity', light.halo);
  write('sun-halo', 'cy', sun.haloY);
  write('sun-halo', 'r', sun.radius * 2.9);
  write('sun-halo', 'opacity', sun.halo);
  write('frame', 'd', drawing.frame);
  write('frame-lit', 'd', drawing.frame);
  write('sun', 'd', sun.path);
  write('sun-warn', 'd', sun.path);
  write('sun-warn', 'opacity', sun.warn);
  drawing.water.forEach((line, index) => {
    write(`water-${index}`, 'opacity', line.opacity);
    write(`left-${index}`, 'd', line.left);
    write(`right-${index}`, 'd', line.right);
    write(`shine-${index}`, 'd', line.shine);
  });
  write('check', 'd', drawing.check);
}

export function Orb({
  state = 'idle',
  variant = 'hublot',
  tone = 'night',
  size = 160,
  fit = 'stage',
  getLevel,
  className,
  style,
}: OrbProps) {
  const reducedMotion = usePrefersReducedMotion();
  const temperament = getOrbVariant(variant);
  const detail = useMemo(() => orbDetail(size, fit), [size, fit]);
  const id = `orb-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const painter = useRef<ReturnType<typeof createPainter> | null>(null);
  const level = useRef(0);
  const getLevelRef = useRef(getLevel);
  const [engine] = useState(() => new OrbEngine(temperament, state));

  useEffect(() => {
    getLevelRef.current = getLevel;
  }, [getLevel]);

  // Le nombre de lignes d'eau suit la taille : on retrouve alors les éléments.
  useLayoutEffect(() => {
    painter.current = svgRef.current ? createPainter(svgRef.current) : null;
  }, [detail]);

  // Changement d'état ou de tempérament : le moteur fond l'ancien dans le nouveau.
  useLayoutEffect(() => {
    engine.setVariant(temperament);
    engine.setPhase(state);
    if (!painter.current) return;
    const pose = reducedMotion
      ? stillPose(temperament, state, detail.lines)
      : engine.sample(detail.lines);
    paint(painter.current, drawPose(pose, detail));
  }, [detail, engine, reducedMotion, state, temperament]);

  const onFrame = useCallback(
    (dt: number) => {
      level.current = followLevel(level.current, getLevelRef.current?.() ?? 0, dt);
      engine.advance(dt, level.current);
      if (painter.current) paint(painter.current, drawPose(engine.sample(detail.lines), detail));
    },
    [detail, engine],
  );
  useFrameLoop(svgRef, onFrame, !reducedMotion);

  const url = (name: string) => `url(#${id}-${name})`;

  return (
    <svg
      ref={svgRef}
      className={[styles.orb, className].filter(Boolean).join(' ')}
      style={style}
      viewBox={orbViewBox(fit)}
      width={size}
      height={size}
      data-tone={tone}
      data-state={state}
      data-variant={temperament.id}
      data-motion={reducedMotion ? 'still' : 'live'}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {/* Le cadre s'efface sous la lumière sur fond clair ; la lumière s'y pose. */}
        <radialGradient id={`${id}-light`} data-part="light" gradientUnits="userSpaceOnUse">
          <stop className={styles.lineUnderLight} offset="0" />
          <stop className={styles.lineUnderLight} offset="0.5" />
          <stop className={styles.line} offset="0.9" />
        </radialGradient>
        <radialGradient id={`${id}-gold`} href={`#${id}-light`}>
          <stop className={styles.gold} offset="0.27" />
          <stop className={styles.gold} offset="0.45" stopOpacity="0.45" />
          <stop className={styles.gold} offset="0.62" stopOpacity="0.08" />
          <stop className={styles.gold} offset="0.8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-halo`}>
          <stop className={styles.halo} offset="0" />
          <stop className={styles.haloSoft} offset="0.35" />
          <stop className={styles.haloEnd} offset="1" />
        </radialGradient>
        <linearGradient id={`${id}-sun`} x1="0" y1="0" x2="0" y2="1">
          <stop className={styles.sunTop} offset="0" />
          <stop className={styles.sunLow} offset="0.9" />
        </linearGradient>
        <linearGradient id={`${id}-left`}>
          <stop className={styles.line} offset="0.85" />
          <stop className={styles.line} offset="1" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-right`}>
          <stop className={styles.line} offset="0" stopOpacity="0" />
          <stop className={styles.line} offset="0.15" />
        </linearGradient>
        <linearGradient id={`${id}-shine`}>
          <stop className={styles.gold} offset="0" stopOpacity="0" />
          <stop className={styles.gold} offset="0.14" />
          <stop className={styles.gold} offset="0.86" />
          <stop className={styles.gold} offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle data-part="sun-halo" fill={url('halo')} />
      <circle data-part="light-halo" r={26} fill={url('halo')} />
      <path data-part="frame" fill={url('light')} />
      <path data-part="frame-lit" fill={url('gold')} />
      <path data-part="sun" fill={url('sun')} />
      <path data-part="sun-warn" className={styles.warn} />
      {Array.from({ length: detail.lines }, (_, index) => (
        <g key={index} data-part={`water-${index}`}>
          <path data-part={`left-${index}`} fill={url('left')} />
          <path data-part={`right-${index}`} fill={url('right')} />
          <path data-part={`shine-${index}`} fill={url('shine')} />
        </g>
      ))}
      <path data-part="check" className={styles.check} />
    </svg>
  );
}
