/**
 * Indicateur de chargement propre à Hublot : dans la bulle du logo, le soleil
 * se couche derrière l'horizon puis se lève de nouveau, et son reflet sur la
 * mer grandit avec lui. CSS seulement : les pièces du logo sont visées par
 * leur attribut `data-part` (voir `logoArt.ts`).
 *
 * Décoratif : l'appelant porte l'information (`role="status"` et un texte).
 * Mouvement réduit : le logo reste immobile, soleil levé.
 */
import { LogoMark } from './Logo';
import styles from './LogoLoader.module.css';
import type { LogoLoaderVariant } from './motionVariants';

interface LogoLoaderProps {
  size?: number;
  /** Variantes comparées dans le Studio ; l'application emploie `rise`. */
  variant?: LogoLoaderVariant;
  className?: string;
}

export function LogoLoader({ size = 72, variant = 'rise', className }: LogoLoaderProps) {
  return (
    <span
      className={[styles.loader, className].filter(Boolean).join(' ')}
      data-variant={variant}
      aria-hidden="true"
    >
      <LogoMark size={size} />
    </span>
  );
}
