/**
 * Certifications (contrat, section 4.14) : celles que Hublot conseille, celles
 * que la personne prévoit et celles qu'elle a. Elles viennent toutes d'un
 * catalogue de certifications réelles : l'IA y choisit, elle n'en invente pas.
 */
import { useId, useState } from 'react';
import { useCertifications } from '../../api/certifications';
import { InfoTip } from '../../design/components/InfoTip';
import { ErrorState, LoadingState } from '../../design/components/States';
import { formatDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { CertificationAdvice } from './CertificationAdvice';
import { CertificationList } from './CertificationList';
import { CertificationSearch } from './CertificationSearch';
import styles from './Certifications.module.css';

export function CertificationsSection() {
  const titleId = useId();
  const certifications = useCertifications();
  const [searching, setSearching] = useState(false);
  const overview = certifications.data;

  return (
    <section aria-labelledby={titleId} className={styles.section}>
      <header>
        <div className={styles.titleRow}>
          <h2 id={titleId}>Certifications</h2>
          <InfoTip label="Les certifications">
            Hublot AI conseille seulement des certifications réelles : celles du Répertoire
            spécifique, le registre officiel de France compétences
            {overview && ` (au ${formatDate(overview.catalogue_updated_at)})`}, et une sélection
            mondiale. Votre CPF peut en financer certaines, sous conditions : vérifiez sur{' '}
            <a href="https://www.moncompteformation.gouv.fr/" target="_blank" rel="noreferrer">
              Mon Compte Formation
            </a>
            .
          </InfoTip>
        </div>
        <p className={styles.quiet}>De quoi prouver ce que vos annonces demandent.</p>
      </header>

      {certifications.isPending && <LoadingState label="Chargement de vos certifications…" />}
      {certifications.isError && (
        <ErrorState
          message={errorMessage(certifications.error)}
          onRetry={() => void certifications.refetch()}
        />
      )}
      {overview && (
        <>
          <div className={styles.layout}>
            <CertificationAdvice overview={overview} />
            <CertificationList items={overview.items} onAdd={() => setSearching(true)} />
          </div>
          <CertificationSearch
            open={searching}
            onClose={() => setSearching(false)}
            known={overview.items}
          />
        </>
      )}
    </section>
  );
}
