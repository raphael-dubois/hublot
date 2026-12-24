/**
 * Vue kanban des candidatures, une colonne par statut.
 *
 * - Souris : glisser-déposer natif (HTML5) d'une carte vers une colonne.
 * - Clavier et écran tactile : le sélecteur « Statut » de chaque carte
 *   déplace la carte ; l'annonce est lue par les lecteurs d'écran.
 */
import { type DragEvent, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ApplicationStatus, ApplicationSummary } from '../../api/types';
import { daysFromToday, formatRelativeDay } from '../../lib/dates';
import { APPLICATION_STATUSES } from '../../lib/enums';
import {
  applicationColumnLabels,
  applicationStatusLabels,
  contractTypeLabels,
} from '../../lib/labels';
import styles from './Applications.module.css';

interface KanbanBoardProps {
  applications: ApplicationSummary[];
  /** Statuts choisis dans les filtres ; vide : tous. Les autres colonnes restent
   *  en place, pour y déposer une carte. */
  shownStatuses: string[];
  /** Nombre réel de cartes par colonne, quand elles ne sont pas toutes chargées. */
  counts?: Record<ApplicationStatus, number>;
  onMove: (application: ApplicationSummary, status: ApplicationStatus) => void;
}

const DRAG_TYPE = 'application/x-hublot-application';

export function KanbanBoard({ applications, shownStatuses, counts, onMove }: KanbanBoardProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<ApplicationStatus | null>(null);

  const byStatus = (status: ApplicationStatus) => applications.filter((a) => a.status === status);

  const drop = (event: DragEvent, status: ApplicationStatus) => {
    event.preventDefault();
    const id = event.dataTransfer.getData(DRAG_TYPE) || draggedId;
    const application = applications.find((a) => a.id === id);
    setDraggedId(null);
    setOverStatus(null);
    if (application && application.status !== status) onMove(application, status);
  };

  return (
    <div className={styles.board}>
      {APPLICATION_STATUSES.map((status) => {
        const items = byStatus(status);
        const filteredOut = shownStatuses.length > 0 && !shownStatuses.includes(status);
        return (
          <section
            key={status}
            className={styles.column}
            data-status={status}
            data-over={overStatus === status || undefined}
            aria-labelledby={`column-${status}`}
            onDragOver={(event) => {
              if (!draggedId) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (overStatus !== status) setOverStatus(status);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                setOverStatus(null);
            }}
            onDrop={(event) => drop(event, status)}
          >
            <h2 id={`column-${status}`} className={styles.columnTitle}>
              <span className={styles.badgeDot} data-status={status} aria-hidden="true" />
              {applicationColumnLabels[status]}{' '}
              <span className={`${styles.columnCount} tabular`}>
                {filteredOut ? '–' : (counts?.[status] ?? items.length)}
              </span>
            </h2>
            {items.length === 0 ? (
              <p className={styles.columnEmpty}>
                {filteredOut ? 'Hors de vos filtres' : 'Aucune candidature'}
              </p>
            ) : (
              <ul className={styles.cards}>
                {items.map((application) => (
                  <KanbanCard
                    key={application.id}
                    application={application}
                    dragging={draggedId === application.id}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_TYPE, application.id);
                      event.dataTransfer.effectAllowed = 'move';
                      setDraggedId(application.id);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setOverStatus(null);
                    }}
                    onMove={(next) => onMove(application, next)}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

interface KanbanCardProps {
  application: ApplicationSummary;
  dragging: boolean;
  onDragStart: (event: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onMove: (status: ApplicationStatus) => void;
}

function KanbanCard({ application, dragging, onDragStart, onDragEnd, onMove }: KanbanCardProps) {
  const { search } = useLocation();
  const due =
    application.status === 'applied' &&
    application.follow_up_at !== null &&
    daysFromToday(application.follow_up_at) <= 0;

  return (
    <li
      className={styles.card}
      draggable
      data-dragging={dragging || undefined}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <Link
        to={`/app/applications/${application.id}`}
        state={{ search }}
        className={styles.cardCompany}
        draggable={false}
      >
        {application.company}
      </Link>
      <p className={styles.cardRole}>{application.job_title}</p>
      {(application.contract_type || application.location) && (
        <p className={styles.cardMeta}>
          {application.contract_type && (
            <span className={styles.tag}>{contractTypeLabels[application.contract_type]}</span>
          )}
          {application.location && <span>{application.location}</span>}
        </p>
      )}
      {application.follow_up_at && application.status === 'applied' && (
        <p className={styles.followUp} data-due={due || undefined}>
          Relance {formatRelativeDay(application.follow_up_at)}
        </p>
      )}
      <label className={styles.move}>
        <span className="visually-hidden">Statut de la candidature {application.company}</span>
        <select
          value={application.status}
          onChange={(event) => onMove(event.target.value as ApplicationStatus)}
          className={styles.moveSelect}
        >
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {applicationStatusLabels[s]}
            </option>
          ))}
        </select>
      </label>
    </li>
  );
}
