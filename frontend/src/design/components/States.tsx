/**
 * États de page : chargement, erreur et vide. Un état vide invite toujours
 * à agir ; une erreur dit ce qui s'est passé et propose de réessayer.
 */
import type { ReactNode } from 'react';
import { LogoScene } from '../../components/LogoScene';
import { HOURS, type PortholeHour } from '../../components/portholeHours';
import { Button } from './Button';
import { AlertIcon } from './icons';
import { Spinner } from './Spinner';
import styles from './States.module.css';

export function LoadingState({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className={styles.loading} role="status">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = "Impossible d'afficher cette section.",
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className={styles.error} role="alert">
      <p className={styles.errorTitle}>
        <AlertIcon size={20} />
        {title}
      </p>
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Réessayer
        </Button>
      )}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** L'heure du hublot : la hauteur du soleil dans la bulle. */
  hour?: PortholeHour;
}

export function EmptyState({ title, children, action, hour = 'morning' }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      <div className={styles.emptyScene}>
        <LogoScene sun={HOURS[hour].elevation} />
      </div>
      <div className={styles.emptyText}>
        <p className={styles.emptyTitle}>{title}</p>
        {children && <div className={styles.emptyBody}>{children}</div>}
        {action && <div className={styles.emptyAction}>{action}</div>}
      </div>
    </div>
  );
}
