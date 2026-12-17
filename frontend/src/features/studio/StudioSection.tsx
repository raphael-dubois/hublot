/**
 * Cadre commun des sections du Studio, et la mention des sections à venir.
 */
import type { ReactNode } from 'react';
import styles from './Studio.module.css';

interface StudioSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

export function StudioSection({ id, title, children }: StudioSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={styles.section}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

/** Une section réservée, pas encore remplie. */
export function Upcoming({ children }: { children: ReactNode }) {
  return (
    <p className={styles.upcoming}>
      <strong>À venir.</strong> {children}
    </p>
  );
}
