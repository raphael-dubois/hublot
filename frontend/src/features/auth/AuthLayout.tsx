/**
 * Mise en page des écrans qui ouvrent une porte : connexion, inscription, et l'accord
 * donné à un agent. Le formulaire à gauche, la bulle du logo où le soleil se lève à
 * droite (masquée sur mobile), ou une autre scène.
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
  /** Remplace la bulle où le soleil se lève. */
  scene?: ReactNode;
  /** La phrase sous la scène. */
  line?: string;
  /** Où mène le logo. */
  home?: string;
}

export function AuthLayout({
  title,
  intro,
  children,
  footer,
  scene = <LogoScene sunrise />,
  line = 'Toutes vos opportunités, une seule fenêtre.',
  home = '/',
}: AuthLayoutProps) {
  return (
    <div className={styles.page}>
      <div className={styles.formSide}>
        <Link to={home} className={styles.brand} aria-label="Hublot, accueil">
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
        <div className={styles.panelScene}>{scene}</div>
        <p className={styles.panelLine}>{line}</p>
      </aside>
    </div>
  );
}
