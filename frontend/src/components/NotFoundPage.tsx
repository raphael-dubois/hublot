/**
 * Page 404 : adresse inconnue.
 */
import { Link } from 'react-router';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { LogoScene } from './LogoScene';
import styles from './FullPageStates.module.css';

export function NotFoundPage() {
  useDocumentTitle('Page introuvable');
  return (
    <main className={styles.screen}>
      <div className={styles.scene}>
        <LogoScene sun={0} />
      </div>
      <h1 className={styles.title}>Cette page est introuvable.</h1>
      <p className={styles.text}>L'adresse ne correspond à aucune page de Hublot.</p>
      <Link to="/">Revenir à l'accueil</Link>
    </main>
  );
}
