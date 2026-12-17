/**
 * Écran d'attente plein écran (chargement de la session ou d'une page) : dans
 * la bulle du logo, le soleil se couche et se lève (`LogoLoader`), et un texte
 * pour les lecteurs d'écran. Même taille et même place que l'écran de
 * démarrage d'`index.html` : on passe de l'un à l'autre sans saut.
 */
import { LogoLoader } from './LogoLoader';
import styles from './FullPageStates.module.css';

export function FullPageLoader({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className={styles.screen} role="status" aria-live="polite">
      <LogoLoader size={72} />
      <p className="visually-hidden">{label}</p>
    </div>
  );
}
