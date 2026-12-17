/**
 * Variante « Bonjour », pour l'accueil de l'assistant : à son apparition, la
 * forme gonfle, le trait se dessine de gauche à droite, puis fait un petit
 * signe (l'onde roule une fois, plus ample) avant de reprendre le repos de la
 * variante de base. Les autres états sont ceux de la base.
 *
 * Le salut suit l'horloge de l'orbe (`t`, depuis son apparition) et non le
 * temps passé dans l'état : revenir au repos plus tard ne le rejoue pas.
 */
import { bump, easeOutCubic, lerp, progress, smoothstep } from '../../math';
import { waveStroke } from '../../shapes';
import { LINE_HALF_WIDTH } from '../geometry';
import { breathingBlob } from '../poses';
import type { OrbVariant } from '../types';

/** Fin du salut, en secondes depuis l'apparition de l'orbe. */
export const HELLO_DURATION = 2.2;

export const helloVariant: OrbVariant = {
  id: 'hello',
  label: 'Bonjour',
  description:
    "Pour l'accueil de l'assistant : la forme gonfle, le trait se dessine puis fait un petit signe.",
  states: {
    idle: {
      pose: ({ t }) => {
        const wave = bump(progress(t, 0.8, 1.2));
        const grow = lerp(0.72, 1, easeOutCubic(progress(t, 0, 0.7)));
        return {
          stroke: waveStroke({
            halfWidth: LINE_HALF_WIDTH - 2,
            amplitude: 6.5 * (1 + 0.9 * wave),
            cycles: 1.15,
            // L'onde roule une fois, vite, pendant le salut, puis reprend sa dérive.
            phase: t * 0.8 + 2.6 * smoothstep(0.8, 2, t),
            edge: 0.35,
            tilt: 0.04 * Math.sin(t * 0.27),
            harmonic: 0.22,
            harmonicPhase: t * 0.55,
          }),
          reveal: [0, easeOutCubic(progress(t, 0.12, 0.85))],
          blob: breathingBlob(t, grow * (1 + 0.05 * wave)),
          sparks: 0,
        };
      },
      still: { t: HELLO_DURATION + 1 },
    },
  },
};
