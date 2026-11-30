/**
 * Répartition des candidatures par statut : une barre segmentée et sa
 * légende chiffrée (la couleur n'est jamais le seul porteur d'information).
 */
import type { ApplicationStatus } from '../api/types';
import { APPLICATION_STATUSES } from '../lib/enums';
import { applicationStatusLabels } from '../lib/labels';
import styles from './StatusBar.module.css';

export function StatusBar({ counts }: { counts: Record<ApplicationStatus, number> }) {
  const total = APPLICATION_STATUSES.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
  return (
    <div className={styles.wrapper}>
      <div className={styles.bar} aria-hidden="true">
        {total > 0 &&
          APPLICATION_STATUSES.filter((s) => counts[s] > 0).map((s) => (
            <span
              key={s}
              className={styles.segment}
              data-status={s}
              style={{ flexGrow: counts[s] }}
            />
          ))}
      </div>
      <ul className={styles.legend}>
        {APPLICATION_STATUSES.map((s) => (
          <li key={s} className={styles.item}>
            <span className={styles.dot} data-status={s} aria-hidden="true" />
            <span className={styles.label}>{applicationStatusLabels[s]}</span>
            <span className={`${styles.count} tabular`}>{counts[s] ?? 0}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
