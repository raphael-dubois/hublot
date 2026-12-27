/**
 * L'alerte de la recherche ouverte : Hublot la relance tout seul, et prévient. Tant que
 * la personne n'a choisi que la cloche, un lien mène aux autres façons d'être prévenue.
 */
import { Link } from 'react-router';
import { useAlertSettings } from '../../api/alerts';
import { useUpdateSearch } from '../../api/jobSearch';
import type { JobSearch } from '../../api/types';
import { InfoTip } from '../../design/components/InfoTip';
import { Switch } from '../../design/components/Switch';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import styles from './Searches.module.css';

export function SearchAlert({ search }: { search: JobSearch }) {
  const update = useUpdateSearch();
  const toast = useToast();
  // L'interrupteur suit le doigt, sans attendre le serveur.
  const asked = update.isPending && update.variables.id === search.id ? update.variables : search;
  const checked = asked.alerts ?? search.alerts;
  return (
    <div className={styles.alert}>
      <Switch
        checked={checked}
        label="M'alerter des nouvelles offres"
        info={
          <InfoTip label="Les alertes">
            Hublot cherche deux fois par jour, entre 7 h et 21 h, même quand il est fermé. Les
            nouvelles offres arrivent dans la cloche. Après 30 jours sans visite, il attend votre
            retour.
          </InfoTip>
        }
        onChange={(alerts) =>
          update.mutate(
            { id: search.id, alerts },
            { onError: (error) => toast.error(errorMessage(error)) },
          )
        }
      />
      {checked && <ElsewhereLink />}
    </div>
  );
}

function ElsewhereLink() {
  const { data: settings } = useAlertSettings();
  if (!settings || settings.email.status === 'on' || settings.push.devices.length > 0) return null;
  return (
    <Link to="/app/settings?section=alerts">
      {settings.email.available
        ? 'Les recevoir aussi par e-mail ou sur mon téléphone'
        : 'Les recevoir aussi sur mon téléphone'}
    </Link>
  );
}
