/**
 * Pour une recherche d'alternance : le service public en connaît d'autres, si la personne
 * qui a installé ce Hublot y branche La bonne alternance. Rien à dire si c'est fait.
 */
import { ExternalIcon } from '../../design/components/icons';
import styles from './Offers.module.css';

const GUIDE_URL =
  'https://github.com/raphael-dubois/hublot/blob/main/docs/DEPLOYMENT.md#la-bonne-alternance';

export function ApprenticeshipNote({ ready }: { ready: boolean }) {
  if (ready) return null;
  return (
    <p className={styles.quiet}>
      La bonne alternance, un service public gratuit, en connaît d'autres.{' '}
      <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className={styles.external}>
        La brancher à Hublot
        <ExternalIcon size={16} />
        <span className="visually-hidden"> (nouvel onglet)</span>
      </a>
    </p>
  );
}
