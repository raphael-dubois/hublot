/**
 * Vue liste des candidatures : un tableau sur grand écran, des fiches serrées
 * sur téléphone. La suite se charge en descendant. Deux candidatures cochées se
 * comparent.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ApplicationSummary } from '../../api/types';
import { ScoreLevel } from '../../components/ScoreLevel';
import { Button, ButtonLink } from '../../design/components/Button';
import { daysFromToday, formatDate, formatRelativeDay, formatShortDay } from '../../lib/dates';
import { contractTypeLabels } from '../../lib/labels';
import styles from './ApplicationList.module.css';
import { StatusBadge } from './StatusBadge';

interface ApplicationListProps {
  applications: ApplicationSummary[];
  /** Nombre total de candidatures, celles qui restent à charger comprises. */
  total: number;
  onMore: () => void;
  loadingMore: boolean;
  /** La suite n'a pas pu se charger. */
  moreFailed: boolean;
}

export function ApplicationList({ applications, total, ...more }: ApplicationListProps) {
  // Les candidatures cochées restent choisies quand les filtres changent : on
  // peut en chercher une, puis l'autre.
  const [chosen, setChosen] = useState<ApplicationSummary[]>([]);
  const { search } = useLocation();
  const isChosen = (id: string) => chosen.some((application) => application.id === id);

  return (
    <div className={styles.list}>
      <table className={styles.table}>
        <caption className="visually-hidden">Liste des candidatures</caption>
        <thead>
          <tr>
            <th scope="col">Comparer</th>
            <th scope="col">Entreprise</th>
            <th scope="col">Poste</th>
            <th scope="col">Compatibilité</th>
            <th scope="col">Statut</th>
            <th scope="col">Contrat</th>
            <th scope="col">Relance</th>
            <th scope="col">Mise à jour</th>
          </tr>
        </thead>
        <tbody>
          {applications.map((application) => (
            <tr key={application.id} data-chosen={isChosen(application.id) || undefined}>
              <td className={styles.choose}>
                <label>
                  <input
                    type="checkbox"
                    checked={isChosen(application.id)}
                    disabled={chosen.length === 2 && !isChosen(application.id)}
                    onChange={(event) =>
                      setChosen(
                        event.target.checked
                          ? [...chosen, application]
                          : chosen.filter((other) => other.id !== application.id),
                      )
                    }
                  />
                  <span className="visually-hidden">Comparer {application.company}</span>
                </label>
              </td>
              <td className={styles.company}>
                <Link to={`/app/applications/${application.id}`} state={{ search }}>
                  {application.company}
                </Link>
              </td>
              <td className={styles.jobTitle}>{application.job_title}</td>
              <td className={styles.score} data-empty={application.score === null || undefined}>
                <ScoreLevel score={application.score} />
              </td>
              <td className={styles.status}>
                <StatusBadge status={application.status} />
              </td>
              <td className={styles.contract} data-empty={!application.contract_type || undefined}>
                {application.contract_type ? contractTypeLabels[application.contract_type] : '–'}
              </td>
              <td className={styles.followUp} data-empty={!application.follow_up_at || undefined}>
                <FollowUp application={application} />
              </td>
              <td className={styles.updated}>{formatRelativeDay(application.updated_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {applications.length < total && <More shown={applications.length} total={total} {...more} />}

      <div aria-live="polite" className={styles.compareRegion}>
        {chosen.length > 0 && (
          <div className={styles.compare} role="group" aria-label="Comparaison">
            <p>
              <strong>{chosen.map((application) => application.company).join(' et ')}</strong>
              {chosen.length === 1 && ' : cochez une deuxième candidature.'}
            </p>
            {chosen.length === 2 && (
              <ButtonLink
                size="sm"
                to={`/app/applications/compare?first=${chosen[0]?.id}&second=${chosen[1]?.id}`}
              >
                Comparer
              </ButtonLink>
            )}
            <Button variant="ghost" size="sm" onClick={() => setChosen([])}>
              Annuler
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Jour de la relance, mis en avant quand elle est à faire. */
function FollowUp({ application }: { application: ApplicationSummary }) {
  const { follow_up_at: day, status } = application;
  if (!day) return '–';
  const due = status === 'applied' && daysFromToday(day) <= 0;
  return (
    <time dateTime={day} title={formatDate(day)} data-due={due || undefined}>
      {formatShortDay(day)}
      {due && <span className="visually-hidden"> (à faire)</span>}
    </time>
  );
}

/** Fin de la partie chargée : la suite arrive en approchant, ou au clic. */
function More({
  shown,
  total,
  onMore,
  loadingMore,
  moreFailed,
}: Pick<ApplicationListProps, 'total' | 'onMore' | 'loadingMore' | 'moreFailed'> & {
  shown: number;
}) {
  const end = useRef<HTMLDivElement>(null);
  const waiting = !loadingMore && !moreFailed;

  useEffect(() => {
    const node = end.current;
    if (!node || !waiting || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) onMore();
      },
      { rootMargin: '600px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown, waiting, onMore]);

  return (
    <div ref={end} className={styles.more}>
      <p>
        {moreFailed
          ? "La suite n'a pas pu se charger."
          : `${shown.toLocaleString('fr-FR')} sur ${total.toLocaleString('fr-FR')}`}
      </p>
      <Button variant="secondary" size="sm" loading={loadingMore} onClick={onMore}>
        {moreFailed ? 'Réessayer' : 'Afficher la suite'}
      </Button>
    </div>
  );
}
