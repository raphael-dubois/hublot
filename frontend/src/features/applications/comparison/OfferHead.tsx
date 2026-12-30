/**
 * En-tête d'une colonne : l'annonce comparée. Le nom de l'entreprise est aussi la
 * liste qui permet d'en choisir une autre ; l'intitulé ouvre la candidature.
 */
import { Link } from 'react-router';
import { useApplicationOptions } from '../../../api/applications';
import type { Application } from '../../../api/types';
import { ChevronDownIcon } from '../../../design/components/icons';
import styles from './Comparison.module.css';

interface OfferHeadProps {
  /** Nom de la liste pour un lecteur d'écran : « Première annonce ». */
  label: string;
  offer: Application | undefined;
  /** L'annonce de l'autre colonne : on ne compare pas une annonce à elle-même. */
  other: Application | undefined;
  /** Hublot conseille celle-ci. */
  advised: boolean;
  onChoose: (id: string) => void;
}

export function OfferHead({ label, offer, other, advised, onChoose }: OfferHeadProps) {
  const options = useApplicationOptions(offer?.id);
  return (
    <th scope="col" abbr={offer?.company}>
      {/* La vraie liste est posée, transparente, sur le nom : il peut ainsi tenir
          sur deux lignes au lieu d'être coupé. */}
      <span className={styles.picker}>
        <span aria-hidden="true">
          {offer?.company ?? 'Choisir une annonce'}
          <ChevronDownIcon />
        </span>
        <select
          aria-label={label}
          value={offer?.id ?? ''}
          onChange={(event) => onChoose(event.target.value)}
        >
          {!offer && <option value="">Choisir une annonce</option>}
          {options.map(({ id, company, job_title }) => (
            <option key={id} value={id} disabled={id === other?.id}>
              {company}, {job_title}
            </option>
          ))}
        </select>
      </span>
      {offer && (
        <Link to={`/app/applications/${offer.id}`} className={styles.jobTitle}>
          {offer.job_title}
        </Link>
      )}
      {advised && <span className={styles.sun}>Conseil de Hublot AI</span>}
    </th>
  );
}
