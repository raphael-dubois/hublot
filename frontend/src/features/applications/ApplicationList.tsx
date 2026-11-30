/**
 * Vue liste des candidatures : un tableau sur grand écran, des fiches
 * empilées sur mobile.
 */
import { Link } from 'react-router';
import type { Application } from '../../api/types';
import { formatDate, formatRelativeDay } from '../../lib/dates';
import { contractTypeLabels } from '../../lib/labels';
import styles from './Applications.module.css';
import { StatusBadge } from './StatusBadge';

export function ApplicationList({ applications }: { applications: Application[] }) {
  return (
    <table className={styles.table}>
      <caption className="visually-hidden">Liste des candidatures</caption>
      <thead>
        <tr>
          <th scope="col">Entreprise</th>
          <th scope="col">Poste</th>
          <th scope="col">Statut</th>
          <th scope="col">Contrat</th>
          <th scope="col">Relance</th>
          <th scope="col">Mise à jour</th>
        </tr>
      </thead>
      <tbody>
        {applications.map((application) => (
          <tr key={application.id}>
            <td data-label="Entreprise">
              <Link to={`/app/applications/${application.id}`} className={styles.tableLink}>
                {application.company}
              </Link>
            </td>
            <td data-label="Poste">{application.job_title}</td>
            <td data-label="Statut">
              <StatusBadge status={application.status} />
            </td>
            <td data-label="Contrat">
              {application.contract_type ? contractTypeLabels[application.contract_type] : '–'}
            </td>
            <td data-label="Relance">
              {application.follow_up_at ? formatDate(application.follow_up_at) : '–'}
            </td>
            <td data-label="Mise à jour">{formatRelativeDay(application.updated_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
