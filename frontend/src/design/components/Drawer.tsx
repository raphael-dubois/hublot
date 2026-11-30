/**
 * Panneau latéral modal, construit sur l'élément natif `<dialog>` : piège du
 * focus, touche Échap et retour du focus au déclencheur sont gérés par le
 * navigateur. Un clic sur le voile ferme le panneau.
 */
import { type ReactNode, useId } from 'react';
import styles from './Drawer.module.css';
import { CloseIcon } from './icons';
import { useModalDialog } from './useModalDialog';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Actions fixées en bas du panneau (Enregistrer, Annuler…). */
  footer?: ReactNode;
  size?: 'md' | 'lg';
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: DrawerProps) {
  const ref = useModalDialog(open);
  const titleId = useId();

  return (
    <dialog
      ref={ref}
      className={styles.drawer}
      data-size={size}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className={styles.panel}>
          <header className={styles.header}>
            <div>
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              {description && <p className={styles.description}>{description}</p>}
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={onClose}
              aria-label="Fermer le panneau"
            >
              <CloseIcon size={20} />
            </button>
          </header>
          <div className={styles.body}>{children}</div>
          {footer && <footer className={styles.footer}>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
