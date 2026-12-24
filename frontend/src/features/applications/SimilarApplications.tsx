/**
 * « Vous suivez peut-être déjà cette offre » : les candidatures qui semblent
 * viser la même annonce. Une information, avec un lien ; rien n'empêche
 * d'enregistrer.
 */
import { Link } from 'react-router';
import { useSimilarApplications } from '../../api/offerReading';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import styles from './SimilarApplications.module.css';
import { StatusBadge } from './StatusBadge';

interface SimilarApplicationsProps {
  company: string;
  jobTitle: string;
  offerUrl: string;
  /** Enregistrement parti ou fini : il n'y a plus rien à chercher. */
  saved: boolean;
}

export function SimilarApplications({
  company,
  jobTitle,
  offerUrl,
  saved,
}: SimilarApplicationsProps) {
  const offer = {
    company: useDebouncedValue(company.trim()),
    job_title: useDebouncedValue(jobTitle.trim()),
    offer_url: useDebouncedValue(offerUrl.trim()),
  };
  const similar = useSimilarApplications(offer, { paused: saved });
  return (
    <div role="status" className={styles.region}>
      {similar.length > 0 && (
        <div className={styles.notice}>
          <p className={styles.title}>Vous suivez peut-être déjà cette offre.</p>
          <ul className={styles.list}>
            {similar.map((application) => (
              <li key={application.id} className={styles.item}>
                <Link to={`/app/applications/${application.id}`} className={styles.link}>
                  {application.job_title}, {application.company}
                </Link>
                <StatusBadge status={application.status} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
