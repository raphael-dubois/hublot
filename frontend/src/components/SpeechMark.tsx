/**
 * « Le Mot », le signe de Hublot l'assistant (voir DESIGN.md, section 6) : une
 * bulle qui écrit. Ses trois lignes se ramassent en trois points quand il
 * réfléchit, s'allongent quand il répond, passent à droite quand la personne
 * parle, puis laissent la place à la coche. L'Aube, elle, est la voix des
 * recruteurs : deux rôles, deux signes.
 *
 * Mêmes règles que `Orb` : une seule boucle, arrêtée hors écran et onglet
 * caché ; aucun rendu React par image ; une pose fixe par état quand le
 * mouvement est réduit ; décorative, l'appelant annonce l'état en texte.
 *
 * Couleurs : `--mark-line` (bulle, texte, coche), `--mark-light` (lumière du
 * contour, ligne en cours) et `--mark-warn` (erreur), réglées par `tone`.
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type OrbFit, orbDetail, orbViewBox } from '../motion/orb/geometry';
import type { OrbMood, OrbState } from '../motion/orb/types';
import { type Painter, createPainter } from '../motion/paint';
import { SpeechMarkEngine, stillSpeechMark } from '../motion/speechMark/engine';
import { type SpeechMarkDrawing, drawSpeechMark } from '../motion/speechMark/shape';
import { useFrameLoop } from '../motion/useFrameLoop';
import { usePrefersReducedMotion } from '../motion/usePrefersReducedMotion';
import { followLevel } from '../motion/voice';
import styles from './SpeechMark.module.css';

export interface SpeechMarkProps {
  /** Un état de l'échange, ou une humeur du signe replié (`folded`, `awake`, `ready`). */
  state?: OrbState | OrbMood;
  /** Se présente une fois à l'apparition : la bulle se dessine, puis le texte arrive. */
  greets?: boolean;
  /** `day` : la coque, claire ou sombre ; `solid` : posé sur une surface pleine et sombre. */
  tone?: 'day' | 'solid';
  /** Taille en pixels. */
  size?: number;
  /** `tight` : la bulle remplit la boîte ; `stage` : de l'air autour. */
  fit?: OrbFit;
  /** Lu à chaque image : le rythme de la réponse, entre 0 et 1. */
  getLevel?: () => number;
  className?: string;
  style?: CSSProperties;
}

const ROWS = [0, 1, 2] as const;

function paint(write: Painter, { frame, lit, rows, check }: SpeechMarkDrawing) {
  write('frame', 'd', frame);
  write('frame-lit', 'd', lit.d);
  write('frame-lit', 'opacity', lit.opacity);
  rows.forEach((row, i) => {
    write(`row-${i}`, 'd', row.d);
    write(`row-${i}`, 'opacity', row.line);
    write(`row-lit-${i}`, 'd', row.d);
    write(`row-lit-${i}`, 'opacity', row.gold);
  });
  write('row-warn', 'd', rows[2]?.d ?? '');
  write('row-warn', 'opacity', rows[2]?.warn ?? 0);
  write('check', 'd', check);
}

export function SpeechMark({
  state = 'idle',
  greets = false,
  tone = 'day',
  size = 56,
  fit = 'tight',
  getLevel,
  className,
  style,
}: SpeechMarkProps) {
  const reducedMotion = usePrefersReducedMotion();
  const detail = useMemo(() => orbDetail(size, fit), [size, fit]);
  const svgRef = useRef<SVGSVGElement>(null);
  const painter = useRef<Painter | null>(null);
  const level = useRef(0);
  const getLevelRef = useRef(getLevel);
  const [engine] = useState(() => new SpeechMarkEngine(state, greets));

  useEffect(() => {
    getLevelRef.current = getLevel;
  }, [getLevel]);

  useLayoutEffect(() => {
    painter.current = svgRef.current ? createPainter(svgRef.current) : null;
  }, []);

  // Changement d'état : le moteur fond l'ancien dans le nouveau.
  useLayoutEffect(() => {
    engine.setPhase(state);
    if (!painter.current) return;
    const pose = reducedMotion ? stillSpeechMark(state) : engine.sample();
    paint(painter.current, drawSpeechMark(pose, detail.hair));
  }, [detail, engine, reducedMotion, state]);

  const onFrame = useCallback(
    (dt: number) => {
      level.current = followLevel(level.current, getLevelRef.current?.() ?? 0, dt);
      engine.advance(dt, level.current);
      if (painter.current) paint(painter.current, drawSpeechMark(engine.sample(), detail.hair));
    },
    [detail, engine],
  );
  useFrameLoop(svgRef, onFrame, !reducedMotion);

  return (
    <svg
      ref={svgRef}
      className={[styles.mark, className].filter(Boolean).join(' ')}
      style={style}
      viewBox={orbViewBox(fit)}
      width={size}
      height={size}
      data-mark="speech"
      data-tone={tone}
      data-state={state}
      data-motion={reducedMotion ? 'still' : 'live'}
      aria-hidden="true"
      focusable="false"
    >
      <path data-part="frame" className={styles.line} />
      <path data-part="frame-lit" className={styles.light} />
      {ROWS.map((i) => (
        <g key={i}>
          <path data-part={`row-${i}`} className={styles.line} />
          <path data-part={`row-lit-${i}`} className={styles.light} />
        </g>
      ))}
      <path data-part="row-warn" className={styles.warn} />
      <path data-part="check" className={styles.line} />
    </svg>
  );
}
