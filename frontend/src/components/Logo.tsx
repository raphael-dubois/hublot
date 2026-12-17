/**
 * Logo Hublot, « La bulle » : une bulle de dialogue ronde où le soleil se lève
 * sur la mer. Même dessin que `assets/logo.svg` (géométrie dans `logoArt.ts`),
 * en version inline pour l'en-tête (pas de requête réseau).
 *
 * Chaque pièce porte une classe et un attribut `data-part` (`sky`, `sun`,
 * `seaDeep`, `sea`, `glint`, `bubble`) pour que les animations puissent la
 * viser. Le dessin n'utilise ni masque ni identifiant : plusieurs logos peuvent
 * cohabiter sur une page sans collision d'`id`.
 */
import {
  LOGO_COLORS,
  LOGO_GLINT,
  LOGO_MONO_GLINT,
  LOGO_MONO_HORIZON,
  LOGO_PATHS,
  LOGO_VIEWBOX,
} from './logoArt';
import styles from './Logo.module.css';

/** `ink` sur fond clair, `paper` sur fond sombre, `mono` en une couleur (`currentColor`). */
export type LogoTone = 'ink' | 'paper' | 'mono';

interface LogoMarkProps {
  size?: number;
  tone?: LogoTone;
  className?: string;
}

/** Le seul pictogramme, sans texte. Décoratif : le nom est porté par le texte voisin. */
export function LogoMark({ size = 32, tone = 'ink', className }: LogoMarkProps) {
  const svgProps = {
    className: [styles.mark, className].filter(Boolean).join(' '),
    'data-tone': tone,
    width: size,
    height: size,
    viewBox: LOGO_VIEWBOX,
    'aria-hidden': true,
    focusable: false,
  } as const;

  if (tone === 'mono') {
    return (
      <svg {...svgProps} fill="currentColor">
        <path className={styles.sun} data-part="sun" d={LOGO_PATHS.sun} />
        <rect className={styles.horizon} data-part="horizon" {...LOGO_MONO_HORIZON} />
        <rect className={styles.glint} data-part="glint" {...LOGO_MONO_GLINT} />
        <path
          className={styles.bubble}
          data-part="bubble"
          fillRule="evenodd"
          d={LOGO_PATHS.bubble}
        />
      </svg>
    );
  }

  return (
    <svg {...svgProps}>
      <path className={styles.sky} data-part="sky" fill={LOGO_COLORS.sky} d={LOGO_PATHS.sky} />
      <path className={styles.sun} data-part="sun" fill={LOGO_COLORS.sun} d={LOGO_PATHS.sun} />
      <path
        className={styles.seaDeep}
        data-part="seaDeep"
        fill={LOGO_COLORS.seaDeep}
        d={LOGO_PATHS.seaDeep}
      />
      <path className={styles.sea} data-part="sea" fill={LOGO_COLORS.sea} d={LOGO_PATHS.sea} />
      <rect className={styles.glint} data-part="glint" fill={LOGO_COLORS.glint} {...LOGO_GLINT} />
      {/* Le cadre reste le dernier élément : il recouvre les bords de la scène. */}
      <path
        className={styles.bubble}
        data-part="bubble"
        fill={tone === 'paper' ? LOGO_COLORS.bubbleOnDark : LOGO_COLORS.bubble}
        fillRule="evenodd"
        d={LOGO_PATHS.bubble}
      />
    </svg>
  );
}

interface LogoProps {
  /** Taille du pictogramme en pixels. */
  size?: number;
  /** Ton sombre (par défaut, sur fond clair) ou clair (sur fond sombre). */
  tone?: 'ink' | 'paper';
}

/** Pictogramme et nom « Hublot ». */
export function Logo({ size = 32, tone = 'ink' }: LogoProps) {
  return (
    <span className={styles.logo} data-tone={tone}>
      <LogoMark size={size} tone={tone} />
      <span className={styles.wordmark}>Hublot</span>
    </span>
  );
}
