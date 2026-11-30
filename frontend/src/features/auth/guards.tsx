/**
 * Gardes de navigation, utilisées comme routes « layout » :
 * - `RequireAuth` : exige une session, sinon renvoie vers `/login` en
 *   conservant la page demandée ;
 * - `RequireOnboarded` : renvoie vers `/onboarding` tant que l'assistant
 *   n'est pas terminé ;
 * - `PublicOnly` : les pages de connexion et d'inscription renvoient vers
 *   l'application si une session existe déjà.
 */
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { useMe } from '../../api/auth';
import { FullPageLoader } from '../../components/FullPageLoader';
import { Button } from '../../design/components/Button';
import styles from '../../components/FullPageStates.module.css';
import { loginUrlFor, safeNext } from '../../lib/navigation';

function SessionError({ onRetry }: { onRetry: () => void }) {
  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>Impossible de vérifier votre session.</h1>
      <p className={styles.text}>
        Le serveur Hublot ne répond pas. Vérifiez votre connexion, puis réessayez.
      </p>
      <Button onClick={onRetry}>Réessayer</Button>
    </main>
  );
}

export function RequireAuth() {
  const { data: user, isPending, isError, refetch } = useMe();
  const location = useLocation();
  if (isPending) return <FullPageLoader />;
  if (isError) return <SessionError onRetry={() => void refetch()} />;
  if (!user) return <Navigate to={loginUrlFor(location.pathname, location.search)} replace />;
  return <Outlet />;
}

export function RequireOnboarded() {
  const { data: user } = useMe();
  if (user && !user.onboarding_completed) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

export function PublicOnly() {
  const { data: user, isPending } = useMe();
  const [params] = useSearchParams();
  if (isPending) return <FullPageLoader />;
  if (user) {
    const target = user.onboarding_completed ? safeNext(params.get('next')) : '/onboarding';
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}
