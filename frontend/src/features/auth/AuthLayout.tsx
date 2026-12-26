/**
 * Mise en page des écrans de connexion et d'inscription : le formulaire à
 * gauche, la bulle du logo où le soleil se lève à droite (masquée sur mobile).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../../components/Logo';
import { LogoScene } from '../../components/LogoScene';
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
        <div className={styles.panelScene}>
          <LogoScene sunrise />
        </div>
        <p className={styles.panelLine}>Toutes vos opportunités, une seule fenêtre.</p>
      </aside>
    </div>
  );
}
