/**
 * En-tête de page : titre (voix Spectral), phrase d'introduction et actions.
 */
import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: ReactNode;
  /** Une phrase courte. Le détail va dans `info`. */
  description?: ReactNode;
  /** Infobulle « ? » à côté du titre (`InfoTip`). */
  info?: ReactNode;
  actions?: ReactNode;
  /** Lien de retour placé au-dessus du titre. */
  back?: ReactNode;
}

export function PageHeader({ title, description, info, actions, back }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      {back && <div className={styles.back}>{back}</div>}
      <div className={styles.row}>
        <div className={styles.text}>
          <div className={styles.title}>
            <h1>{title}</h1>
            {info}
          </div>
          {description && <p className={styles.description}>{description}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </header>
  );
}
