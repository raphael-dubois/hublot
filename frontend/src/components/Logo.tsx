/**
 * Logo Hublot : un anneau, un ciel, une mer et un soleil à moitié levé sur
 * l'horizon. Même dessin que `assets/logo.svg`, en version inline pour
 * l'en-tête (pas de requête réseau, couleurs pilotées par les jetons).
 * Le dessin n'utilise ni masque ni identifiant : plusieurs logos peuvent
 * cohabiter sur une page sans collision d'`id`.
 */
import styles from './Logo.module.css';

interface LogoMarkProps {
  size?: number;
  className?: string;
}

/** Segment de mer : la partie du disque (r = 196) située sous l'horizon (y = 290). */
const SEA_PATH = 'M62.97 290A196 196 0 0 0 449.03 290Z';

/** Le seul pictogramme, sans texte. Décoratif : le nom est porté par le texte voisin. */
export function LogoMark({ size = 32, className }: LogoMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="256" cy="256" r="196" fill="var(--sky, #e4eef1)" />
      <circle cx="318" cy="290" r="74" fill="var(--cire, #ffc933)" />
      <path d={SEA_PATH} fill="var(--sea, #1b5e7b)" />
      <circle cx="256" cy="256" r="220" fill="none" stroke="var(--ink, #10293a)" strokeWidth="48" />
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
      <LogoMark size={size} className={tone === 'paper' ? styles.markOnDark : undefined} />
      <span className={styles.wordmark}>Hublot</span>
    </span>
  );
}
