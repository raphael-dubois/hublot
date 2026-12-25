/**
 * Ce qui se répète partout où une certification s'affiche : qui la délivre, sa
 * page officielle, et sa sortie prochaine du registre.
 */
import type { Certification } from '../../api/types';
import { ExternalIcon } from '../../design/components/icons';
import { daysFromToday, formatDate } from '../../lib/dates';
import styles from './Certifications.module.css';

/** Avant ce délai, l'échéance ne change rien : il reste le temps de la passer. */
const SOON_DAYS = 90;

export function CertificationSource({ certification }: { certification: Certification }) {
  return (
    <p className={styles.source}>
      {certification.issuer && <span>{certification.issuer}</span>}
      <a href={certification.url} target="_blank" rel="noreferrer" className={styles.official}>
        Page officielle
        <ExternalIcon size={14} />
        <span className="visually-hidden"> de {certification.title} (nouvel onglet)</span>
      </a>
    </p>
  );
}

/** À savoir avant de s'inscrire : une certification peut quitter le registre. */
export function RegistryNote({
  certification: { active, valid_until },
}: {
  certification: Certification;
}) {
  if (!active) return <p className={styles.note}>Sortie du registre officiel.</p>;
  if (!valid_until || daysFromToday(valid_until) > SOON_DAYS) return null;
  return <p className={styles.note}>Au registre jusqu'au {formatDate(valid_until)}.</p>;
}
