/**
 * Écran d'attente plein écran (chargement de la session ou d'une page) :
 * un petit hublot qui « réfléchit », et un texte pour les lecteurs d'écran.
 */
import { Porthole } from './Porthole';
import styles from './FullPageStates.module.css';

export function FullPageLoader({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className={styles.screen} role="status" aria-live="polite">
      <div className={styles.porthole}>
        <Porthole hour="morning" state="thinking" />
      </div>
      <p className="visually-hidden">{label}</p>
    </div>
  );
}
