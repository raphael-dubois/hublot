/**
 * Un petit trait animé (voir `motion/glyphs.ts`) : l'indicateur de réflexion
 * de l'assistant, le curseur du texte qui arrive, l'erreur sans brutalité.
 * Même principe que l'orbe : une boucle `requestAnimationFrame` arrêtée hors
 * écran, aucun rendu React par image, une pose fixe si le mouvement est réduit.
 *
 * Décoratif (`aria-hidden`) : le texte voisin porte l'information. Couleur :
 * `currentColor`. Pour rejouer un glyphe qui s'arrête, changer sa `key`.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { type GlyphDefinition, glyphPath } from '../motion/glyphs';
import { useFrameLoop } from '../motion/useFrameLoop';
import { usePrefersReducedMotion } from '../motion/usePrefersReducedMotion';
import styles from './StrokeGlyph.module.css';

interface StrokeGlyphProps {
  glyph: GlyphDefinition;
  /** Hauteur en pixels ; la largeur suit les proportions du glyphe. */
  height: number;
  /** Épaisseur minimale du trait à l'écran, en pixels. */
  minStrokePx?: number;
  className?: string;
}

export function StrokeGlyph({ glyph, height, minStrokePx = 1.5, className }: StrokeGlyphProps) {
  const reducedMotion = usePrefersReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const clock = useRef(0);
  const [finished, setFinished] = useState(false);

  const paint = useCallback(
    (t: number) => pathRef.current?.setAttribute('d', glyphPath(glyph, t)),
    [glyph],
  );

  useLayoutEffect(() => {
    paint(reducedMotion ? glyph.still : clock.current);
  }, [glyph, paint, reducedMotion]);

  const onFrame = useCallback(
    (dt: number) => {
      clock.current += dt;
      const { duration } = glyph;
      if (duration !== undefined && clock.current >= duration) {
        paint(duration);
        setFinished(true);
        return;
      }
      paint(clock.current);
    },
    [glyph, paint],
  );
  useFrameLoop(svgRef, onFrame, !reducedMotion && !finished);

  const viewHeight = Number(glyph.viewBox.split(' ')[3]) || 1;
  const width = Math.round(height * glyph.aspect * 100) / 100;
  // Le trait garde une épaisseur lisible quand le glyphe est tout petit.
  const strokeWidth = Math.max(glyph.strokeWidth, (minStrokePx * viewHeight) / height);

  return (
    <svg
      ref={svgRef}
      className={[styles.glyph, className].filter(Boolean).join(' ')}
      viewBox={glyph.viewBox}
      width={width}
      height={height}
      data-glyph={glyph.id}
      data-motion={reducedMotion ? 'still' : 'live'}
      aria-hidden="true"
      focusable="false"
    >
      <path ref={pathRef} className={styles.stroke} strokeWidth={strokeWidth} />
    </svg>
  );
}
