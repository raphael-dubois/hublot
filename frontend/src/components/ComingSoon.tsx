/**
 * Page provisoire des sections livrées dans une phase ultérieure.
 * Elle disparaît au fil des phases P1 à P4.
 */
import { useDocumentTitle } from '../lib/useDocumentTitle';
import styles from './FullPageStates.module.css';

export function ComingSoon({ title }: { title: string }) {
  useDocumentTitle(title);
  return (
    <section className={styles.screen}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.text}>Cette section arrive dans une prochaine version.</p>
    </section>
  );
}
