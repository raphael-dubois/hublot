/**
 * La scène du logo, « La bulle », en grand : là où Hublot accueille, attend ou
 * raconte une progression (connexion, inscription, états vides, compétence en
 * cours, pages d'erreur). Même dessin que `LogoMark` (géométrie dans
 * `logoArt.ts`), avec un soleil entier qui se lève derrière la mer : elle est
 * dessinée devant lui, donc ni masque ni identifiant.
 *
 * Décorative (`aria-hidden`) : le texte voisin porte l'information. Mouvement
 * réduit : le soleil passe d'une hauteur à l'autre sans glisser.
 */
import type { CSSProperties } from 'react';
import { LOGO_COLORS, LOGO_GLINT, LOGO_PATHS, LOGO_SUN, LOGO_VIEWBOX, sunOffset } from './logoArt';
import marks from './Logo.module.css';
import styles from './LogoScene.module.css';

interface LogoSceneProps {
  /**
   * Hauteur du soleil : 0 (il point à l'horizon) à 1 (levé, posé sur l'eau).
   * Sans elle, la hauteur du logo.
   */
  sun?: number;
  /** Le soleil se lève une fois à l'apparition. */
  sunrise?: boolean;
  /** Hublot travaille : le soleil monte et descend lentement. */
  busy?: boolean;
  className?: string;
}

export function LogoScene({ sun, sunrise = false, busy = false, className }: LogoSceneProps) {
  const offset = sun === undefined ? 0 : sunOffset(sun);
  return (
    <svg
      className={[styles.scene, className].filter(Boolean).join(' ')}
      viewBox={LOGO_VIEWBOX}
      data-sunrise={sunrise || undefined}
      data-busy={busy || undefined}
      aria-hidden="true"
      focusable="false"
    >
      <path className={marks.sky} data-part="sky" fill={LOGO_COLORS.sky} d={LOGO_PATHS.sky} />
      <g className={styles.height} style={{ '--sun-offset': `${offset}px` } as CSSProperties}>
        <circle
          className={[marks.sun, styles.sun].join(' ')}
          data-part="sun"
          fill={LOGO_COLORS.sun}
          {...LOGO_SUN}
        />
      </g>
      <path
        className={marks.seaDeep}
        data-part="seaDeep"
        fill={LOGO_COLORS.seaDeep}
        d={LOGO_PATHS.seaDeep}
      />
      <path className={marks.sea} data-part="sea" fill={LOGO_COLORS.sea} d={LOGO_PATHS.sea} />
      <rect className={marks.glint} data-part="glint" fill={LOGO_COLORS.glint} {...LOGO_GLINT} />
      <path
        className={marks.bubble}
        data-part="bubble"
        fill={LOGO_COLORS.bubble}
        fillRule="evenodd"
        d={LOGO_PATHS.bubble}
      />
    </svg>
  );
}
