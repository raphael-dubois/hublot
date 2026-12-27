/**
 * Section « Alertes » des paramètres : où recevoir les nouvelles offres, en plus de la
 * cloche. Tout est coupé au départ. Sans serveur de courrier, l'e-mail n'est pas proposé.
 */
import { useAlertSettings } from '../../api/alerts';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { EmailAlerts } from './EmailAlerts';
import { PhoneAlerts } from './PhoneAlerts';
import styles from './Settings.module.css';

export function AlertsSection() {
  const settings = useAlertSettings();
  if (settings.isPending) return <LoadingState />;
  if (settings.isError)
    return (
      <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
    );
  const { email, push } = settings.data;
  return (
    <div className={styles.stack}>
      {email.available && <EmailAlerts email={email} />}
      <PhoneAlerts push={push} />
    </div>
  );
}
