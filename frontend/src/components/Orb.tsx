/**
 * L'orbe, le compagnon animé de Hublot (voir DESIGN.md, section 6) : un rond
 * bleu organique, traversé d'un trait clair qui semble tracé au feutre.
 * Le trait est l'horizon de Hublot : il ondule quand l'orbe parle, s'apaise
 * quand elle écoute, écrit des boucles quand elle réfléchit, se pose en coche
 * à la réussite. D'un état à l'autre, il se transforme sans jamais se couper.
 *
 * - Une seule boucle d'animation par orbe, arrêtée hors écran et onglet caché.
 * - Aucun rendu React par image : les attributs SVG sont écrits directement.
 * - Le niveau sonore est lu à chaque image par `getLevel` (pas une prop qui
 *   changerait 60 fois par seconde).
 * - Mouvement réduit : une pose fixe et lisible par état, sans animation.
 * - Décorative (`aria-hidden`) : l'appelant annonce l'état en texte, dans une
 *   région `aria-live`, comme pour `Porthole`.
 *
 * Couleurs : variables CSS `--orb-disc`, `--orb-blob`, `--orb-stroke`,
 * `--orb-stroke-inside` (partie du trait sur la forme) et `--orb-spark`,
 * réglées par `tone` et surchargeables par l'appelant.
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { DISC_RADIUS, ORB_VIEWBOX, strokeWidthFor } from '../motion/orb/geometry';
import { OrbEngine, stillPose } from '../motion/orb/engine';
import { drawPose, type OrbDrawing } from '../motion/orb/render';
import type { OrbState } from '../motion/orb/types';
import { getOrbVariant } from '../motion/orb/variants';
import { useFrameLoop } from '../motion/useFrameLoop';
import { usePrefersReducedMotion } from '../motion/usePrefersReducedMotion';
import { followLevel } from '../motion/voice';
import styles from './Orb.module.css';

export type { OrbState } from '../motion/orb/types';

export interface OrbProps {
  state?: OrbState;
  /** Identifiant d'une variante enregistrée (`wave`, `loops`, `orbit`, `horizon`…). */
  variant?: string;
  /** `night` : salle d'entretien (fond Nuit) ; `day` : fond clair (futur chatbot). */
  tone?: 'night' | 'day';
  /** Taille en pixels. */
  size?: number;
  /** Lu à chaque image : niveau sonore entre 0 et 1 (voix de l'orbe ou micro). */
  getLevel?: () => number;
  /** Disque de fond à peine visible. */
  backdrop?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function Orb({
  state = 'idle',
  variant = 'wave',
  tone = 'night',
  size = 160,
  getLevel,
  backdrop = true,
  className,
  style,
}: OrbProps) {
  const reducedMotion = usePrefersReducedMotion();
  const variantDefinition = getOrbVariant(variant);
  const clipId = `orb-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const strokeBackRef = useRef<SVGPathElement>(null);
  const strokeFrontRef = useRef<SVGPathElement>(null);
  const strokeInsideRef = useRef<SVGPathElement>(null);
  const blobRef = useRef<SVGGElement>(null);
  const blobARef = useRef<SVGPathElement>(null);
  const blobBRef = useRef<SVGPathElement>(null);
  const bridgeRef = useRef<SVGPathElement>(null);
  const clipARef = useRef<SVGPathElement>(null);
  const clipBRef = useRef<SVGPathElement>(null);
  const clipBridgeRef = useRef<SVGPathElement>(null);
  const sparksRef = useRef<SVGPathElement>(null);
  const painted = useRef(new WeakMap<Element, string>());
  const clock = useRef(0);
  const level = useRef(0);
  const getLevelRef = useRef(getLevel);
  const [engine] = useState(() => new OrbEngine(variantDefinition, state, 0));

  useEffect(() => {
    getLevelRef.current = getLevel;
  }, [getLevel]);

  /** Recopie un dessin dans le DOM, en n'écrivant que ce qui a changé. */
  const paint = useCallback((drawing: OrbDrawing) => {
    const write = (element: Element | null, attribute: string, value: string) => {
      if (!element || painted.current.get(element) === value) return;
      painted.current.set(element, value);
      element.setAttribute(attribute, value);
    };
    write(strokeBackRef.current, 'd', drawing.strokeBack);
    write(strokeFrontRef.current, 'd', drawing.strokeFront);
    write(strokeInsideRef.current, 'd', drawing.strokeFront);
    write(blobARef.current, 'd', drawing.blobA);
    write(blobBRef.current, 'd', drawing.blobB);
    write(bridgeRef.current, 'd', drawing.bridge);
    write(clipARef.current, 'd', drawing.blobA);
    write(clipBRef.current, 'd', drawing.blobB);
    write(clipBridgeRef.current, 'd', drawing.bridge);
    write(sparksRef.current, 'd', drawing.sparks);
    write(blobRef.current, 'opacity', String(Math.round(drawing.blobOpacity * 1000) / 1000));
  }, []);

  // Changement d'état ou de variante : le moteur fige la pose et lance la métamorphose.
  useLayoutEffect(() => {
    engine.setVariant(variantDefinition, clock.current, level.current);
    engine.setState(state, clock.current, level.current);
    if (reducedMotion) paint(drawPose(stillPose(variantDefinition, state), 0));
    else paint(drawPose(engine.sample(clock.current, level.current), clock.current));
  }, [engine, paint, reducedMotion, state, variantDefinition]);

  const onFrame = useCallback(
    (dt: number) => {
      clock.current += dt;
      level.current = followLevel(level.current, getLevelRef.current?.() ?? 0, dt);
      paint(drawPose(engine.sample(clock.current, level.current), clock.current));
    },
    [engine, paint],
  );
  useFrameLoop(svgRef, onFrame, !reducedMotion);

  const strokeWidth = strokeWidthFor(size);

  return (
    <svg
      ref={svgRef}
      className={[styles.orb, className].filter(Boolean).join(' ')}
      style={style}
      viewBox={ORB_VIEWBOX}
      width={size}
      height={size}
      data-tone={tone}
      data-state={state}
      data-variant={variantDefinition.id}
      data-motion={reducedMotion ? 'still' : 'live'}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <path ref={clipARef} />
          <path ref={clipBRef} />
          <path ref={clipBridgeRef} />
        </clipPath>
      </defs>
      {backdrop && <circle className={styles.disc} r={DISC_RADIUS} />}
      <path ref={strokeBackRef} className={styles.stroke} strokeWidth={strokeWidth} />
      <g ref={blobRef} className={styles.blob}>
        <path ref={blobARef} />
        <path ref={blobBRef} />
        <path ref={bridgeRef} />
      </g>
      <path ref={strokeFrontRef} className={styles.stroke} strokeWidth={strokeWidth} />
      {/* La partie du trait posée sur la forme, dans sa propre couleur. */}
      <path
        ref={strokeInsideRef}
        className={styles.strokeInside}
        strokeWidth={strokeWidth}
        clipPath={`url(#${clipId})`}
      />
      <path ref={sparksRef} className={styles.sparks} strokeWidth={strokeWidth * 0.7} />
    </svg>
  );
}
