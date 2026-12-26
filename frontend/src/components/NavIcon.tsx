/**
 * Pictogrammes de la navigation, dessinés à la main (trait de 1,6, extrémités
 * rondes). Chacun a une pièce qui prend la lumière : elle reste Ciel, s'éclaire
 * au survol, et passe au Ciré sur la page ouverte (DESIGN.md, section 5).
 * Décoratifs : le nom de la page est écrit à côté.
 */
import type { ReactNode } from 'react';
import styles from './Navigation.module.css';

export type NavIconName =
  | 'today'
  | 'offers'
  | 'applications'
  | 'interviews'
  | 'skills'
  | 'journal'
  | 'memory'
  | 'settings'
  | 'logout';

/** Les traits, puis la pièce qui prend la lumière. */
const DRAWINGS: Record<NavIconName, readonly [ReactNode, ReactNode]> = {
  // Le soleil sur l’horizon.
  today: [
    <>
      <path d="M2.75 17h18.5M8.25 20.5h7.5M12 4.25v2.5M4.6 7.85l1.75 1.75M19.4 7.85l-1.75 1.75" />
    </>,
    <>
      <path d="M7.25 17a4.75 4.75 0 0 1 9.5 0Z" />
    </>,
  ],
  // Une annonce, sa ligne surlignée.
  offers: [
    <>
      <rect x="4.25" y="3.25" width="15.5" height="17.5" rx="2.75" />
      <path d="M8 7.6h5M8 16.4h6.5" />
    </>,
    <>
      <rect x="7.5" y="10.2" width="9" height="3.6" rx="1.2" stroke="none" />
    </>,
  ],
  // Un avion en papier : c’est parti.
  applications: [
    <>
      <path d="M20.75 3.25 3.5 9.6l6.9 4 4 6.9 6.35-17.25Z" />
    </>,
    <>
      <path d="m20.75 3.25-10.35 10.35 4 6.9 6.35-17.25Z" />
    </>,
  ],
  // Un micro.
  interviews: [
    <>
      <path d="M5.25 11.25a6.75 6.75 0 0 0 13.5 0M12 18v3M8.75 21h6.5" />
    </>,
    <>
      <rect x="8.75" y="2.75" width="6.5" height="11.75" rx="3.25" />
    </>,
  ],
  // Des marches, et le palier suivant.
  skills: [
    <>
      <path d="M3.25 20.25h5v-5h5v-5h5.25" />
    </>,
    <>
      <circle cx="18.25" cy="5" r="2.5" />
    </>,
  ],
  // Un carnet et son signet.
  journal: [
    <>
      <path d="M6.5 3.25h10.75a2 2 0 0 1 2 2v13.5a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V5.25a2 2 0 0 1 2-2ZM8 16.25h7.5" />
    </>,
    <>
      <path d="M11 3.25h5v8.25l-2.5-2-2.5 2V3.25Z" />
    </>,
  ],
  // Une médaille.
  memory: [
    <>
      <path d="m8.4 13.6-1.65 7.15L12 18l5.25 2.75-1.65-7.15" />
    </>,
    <>
      <circle cx="12" cy="8.75" r="5.5" />
    </>,
  ],
  settings: [
    <>
      <path d="M10.78 5.21L11.01 3.16L12.99 3.16L13.22 5.21L15.94 6.34L17.55 5.04L18.96 6.45L17.66 8.06L18.79 10.78L20.84 11.01L20.84 12.99L18.79 13.22L17.66 15.94L18.96 17.55L17.55 18.96L15.94 17.66L13.22 18.79L12.99 20.84L11.01 20.84L10.78 18.79L8.06 17.66L6.45 18.96L5.04 17.55L6.34 15.94L5.21 13.22L3.16 12.99L3.16 11.01L5.21 10.78L6.34 8.06L5.04 6.45L6.45 5.04L8.06 6.34Z" />
    </>,
    <>
      <circle cx="12" cy="12" r="2.6" />
    </>,
  ],
  logout: [
    <>
      <path d="M13.5 4.25H6.25a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h7.25M10 12h10M16.5 8.25 20.25 12l-3.75 3.75" />
    </>,
    null,
  ],
};

export function NavIcon({ name, size = 22 }: { name: NavIconName; size?: number }) {
  const [lines, light] = DRAWINGS[name];
  return (
    <svg
      className={styles.icon}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <g className={styles.iconLight}>{light}</g>
      {lines}
    </svg>
  );
}
