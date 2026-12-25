/**
 * Vue liste des candidatures : un tableau sur grand écran, des fiches serrées
 * sur téléphone. La suite se charge en descendant. Deux candidatures cochées se
 * comparent.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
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
  hasMore: boolean;
  onMore: () => void;
  loadingMore: boolean;
  /** La suite n'a pas pu se charger. */
  moreFailed: boolean;
}

export function ApplicationList({ applications, total, hasMore, ...more }: ApplicationListProps) {
  // Les candidatures cochées restent choisies quand les filtres changent : on
  // peut en chercher une, puis l'autre.
  const [chosen, setChosen] = useState<ApplicationSummary[]>([]);
  const { search } = useLocation();
  const isTicked = ({ id }: ApplicationSummary) => chosen.some((other) => other.id === id);
  const tick = useCallback(
    (application: ApplicationSummary, ticked: boolean) =>
      setChosen((list) =>
        ticked ? [...list, application] : list.filter((other) => other.id !== application.id),
      ),
    [],
  );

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
            <Row
              key={application.id}
              application={application}
              ticked={isTicked(application)}
              // Une comparaison porte sur deux candidatures.
              locked={chosen.length === 2 && !isTicked(application)}
              onTick={tick}
              search={search}
            />
          ))}
        </tbody>
      </table>

      {hasMore && <More shown={applications.length} total={total} {...more} />}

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
                state={{ search }}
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

interface RowProps {
  application: ApplicationSummary;
  ticked: boolean;
  locked: boolean;
  onTick: (application: ApplicationSummary, ticked: boolean) => void;
  /** Filtres de la liste, pour y revenir depuis la candidature. */
  search: string;
}

/** Une candidature. Mémorisée : cocher une ligne n'en redessine pas mille autres. */
const Row = memo(function Row({ application, ticked, locked, onTick, search }: RowProps) {
  return (
    <tr data-chosen={ticked || undefined}>
      <td className={styles.choose}>
        <label>
          <input
            type="checkbox"
            checked={ticked}
            disabled={locked}
            onChange={(event) => onTick(application, event.target.checked)}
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
  );
});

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
      (entries) => {
        // Le navigateur regroupe parfois plusieurs signaux : le dernier fait foi.
        if (entries.at(-1)?.isIntersecting) onMore();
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
