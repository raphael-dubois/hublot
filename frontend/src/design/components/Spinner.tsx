/**
 * Indicateur d'attente circulaire. Décoratif : le texte voisin (ou
 * `aria-busy`) porte l'information pour les lecteurs d'écran.
 */
import styles from './Spinner.module.css';

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return <span className={styles.spinner} data-size={size} aria-hidden="true" />;
}
