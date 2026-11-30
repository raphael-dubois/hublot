/**
 * Pastille de statut d'une candidature : couleur et libellé (jamais la
 * couleur seule).
 */
import type { ApplicationStatus } from '../../api/types';
import { applicationStatusLabels } from '../../lib/labels';
import styles from './Applications.module.css';

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className={styles.badge} data-status={status}>
      <span className={styles.badgeDot} aria-hidden="true" />
      {applicationStatusLabels[status]}
    </span>
  );
}
