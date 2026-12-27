/**
 * L'alerte de la recherche ouverte : Hublot la relance tout seul, et prévient.
 */
import { useUpdateSearch } from '../../api/jobSearch';
import type { JobSearch } from '../../api/types';
import { InfoTip } from '../../design/components/InfoTip';
import { Switch } from '../../design/components/Switch';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';

export function SearchAlert({ search }: { search: JobSearch }) {
  const update = useUpdateSearch();
  const toast = useToast();
  // L'interrupteur suit le doigt, sans attendre le serveur.
  const asked = update.isPending && update.variables.id === search.id ? update.variables : search;
  return (
    <Switch
      checked={asked.alerts ?? search.alerts}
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
  );
}
