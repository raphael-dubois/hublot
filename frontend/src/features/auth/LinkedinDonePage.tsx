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

const ERROR_MESSAGES: Record<string, string> = {
  LINKEDIN_DISABLED:
    "La connexion avec LinkedIn n'est pas disponible sur ce serveur. Connectez-vous avec votre adresse e-mail.",
  LINKEDIN_ALREADY_LINKED:
    'Ce compte LinkedIn est déjà lié à un autre compte Hublot. Connectez-vous avec ce compte, ou utilisez un autre profil LinkedIn.',
  UNAUTHENTICATED:
    'Votre session a expiré pendant la liaison. Reconnectez-vous, puis recommencez depuis les paramètres.',
};
const DEFAULT_ERROR =
  "La connexion avec LinkedIn n'a pas abouti. Réessayez, ou connectez-vous avec votre adresse e-mail.";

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

  const code = params.get('code') ?? '';
  return (
    <main className={styles.screen}>
      <div className={styles.porthole}>
        <Porthole hour="dusk" />
      </div>
      <h1 className={styles.title}>La connexion avec LinkedIn a échoué.</h1>
      <p className={styles.text}>{(success ? null : ERROR_MESSAGES[code]) ?? DEFAULT_ERROR}</p>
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
