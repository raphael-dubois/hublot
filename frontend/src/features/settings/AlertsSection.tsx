/**
 * Section « Alertes » des paramètres : où recevoir les nouvelles offres, en plus de la
 * cloche. Tout est coupé au départ. Sans serveur de courrier, l'e-mail n'est pas proposé.
 * Un compte qui ne peut pas chercher d'offres n'a rien à recevoir : la section le dit.
 */
import { useAlertSettings } from '../../api/alerts';
import { useJobSearches } from '../../api/jobSearch';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { EmailAlerts } from './EmailAlerts';
import { PhoneAlerts } from './PhoneAlerts';
import styles from './Settings.module.css';

export function AlertsSection() {
  const settings = useAlertSettings();
  const searches = useJobSearches();
  if (settings.isPending || searches.isPending) return <LoadingState />;
  if (settings.isError)
    return (
      <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
    );
  const { email, push } = settings.data;
  const access = searches.data?.access ?? 'open';
  // Ce qui est déjà actif reste réglable, même si l'accès a été retiré depuis.
  if (access !== 'open' && email.status === 'off' && push.devices.length === 0)
    return (
      <p className={styles.sectionIntro}>
        Elles annoncent de nouvelles offres.{' '}
        {access === 'off'
          ? "La recherche d'offres est coupée sur ce serveur."
          : "La recherche d'offres n'est pas ouverte à votre compte."}
      </p>
    );
  return (
    <>
      <p className={styles.sectionIntro}>
        Où recevoir vos nouvelles offres, en plus de la cloche ?
      </p>
      <div className={styles.stack}>
        {email.available && <EmailAlerts email={email} />}
        <PhoneAlerts push={push} />
      </div>
    </>
  );
}
