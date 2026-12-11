/**
 * Retour de LinkedIn (`/auth/linkedin/done`). Le backend y redirige avec
 * `status=success&new_user=…&mode=…` ou `status=error&code=…`.
 * Succès : onboarding pour un nouveau compte, tableau de bord sinon, ou
 * paramètres après une liaison. Erreur : un message clair selon le code.
 */
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useSearchParams } from 'react-router';
import { fetchMe } from '../../api/auth';
import { queryKeys } from '../../api/keys';
import { FullPageLoader } from '../../components/FullPageLoader';
import { Porthole } from '../../components/Porthole';
import { ButtonLink } from '../../design/components/Button';
import styles from '../../components/FullPageStates.module.css';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { linkedinError } from './linkedinErrors';

export function LinkedinDonePage() {
  useDocumentTitle('Connexion avec LinkedIn');
  const [params] = useSearchParams();
  const success = params.get('status') === 'success';
  const mode = params.get('mode') === 'link' ? 'link' : 'login';
  const newUser = params.get('new_user') === 'true';
  // Le cookie de session vient d'être posé : on relit l'utilisateur sans se fier au cache.
  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    enabled: success,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  if (success) {
    if (me.isPending || me.isFetching) return <FullPageLoader label="Connexion avec LinkedIn…" />;
    const user = me.data;
    if (user) {
      if (mode === 'link') return <Navigate to="/app/settings?section=account" replace />;
      return (
        <Navigate to={newUser || !user.onboarding_completed ? '/onboarding' : '/app'} replace />
      );
    }
  }

  const error = linkedinError(success ? null : params.get('code'));
  return (
    <main className={styles.screen}>
      <div className={styles.porthole}>
        <Porthole hour="dusk" />
      </div>
      <h1 className={styles.title}>{error.title}</h1>
      <p className={styles.text}>{error.text}</p>
      <div className={styles.actions}>
        {mode === 'link' ? (
          <ButtonLink to="/app/settings?section=account">Revenir aux paramètres</ButtonLink>
        ) : (
          <ButtonLink to="/login">Revenir à la connexion</ButtonLink>
        )}
        <Link to="/">Accueil</Link>
      </div>
    </main>
  );
}
