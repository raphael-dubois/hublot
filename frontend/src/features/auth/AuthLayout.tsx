/**
 * Mise en page des écrans de connexion et d'inscription : le formulaire à
 * gauche, un hublot au matin à droite (masqué sur mobile).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../../components/Logo';
import { Porthole } from '../../components/Porthole';
import styles from './AuthLayout.module.css';

interface AuthLayoutProps {
  title: string;
  intro: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout({ title, intro, children, footer }: AuthLayoutProps) {
  return (
    <div className={styles.page}>
      <div className={styles.formSide}>
        <Link to="/" className={styles.brand} aria-label="Hublot, accueil">
          <Logo />
        </Link>
        <main className={styles.main}>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.intro}>{intro}</p>
          {children}
          {footer && <div className={styles.footer}>{footer}</div>}
        </main>
      </div>
      <aside className={styles.panel} aria-hidden="true">
        <div className={styles.panelPorthole}>
          <Porthole hour="morning" />
        </div>
        <p className={styles.panelLine}>Toutes vos opportunités, une seule fenêtre.</p>
      </aside>
    </div>
  );
}
