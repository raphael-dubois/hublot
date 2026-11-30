/**
 * Limite d'erreur des routes : affichée si une page plante ou si son code
 * ne peut pas être chargé (par exemple après une mise à jour de l'application).
 */
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '../design/components/Button';
import { Porthole } from './Porthole';
import styles from './FullPageStates.module.css';

export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  if (import.meta.env.DEV) console.error(error);

  return (
    <main className={styles.screen}>
      <div className={styles.porthole}>
        <Porthole hour="dusk" />
      </div>
      <h1 className={styles.title}>
        {notFound ? 'Cette page est introuvable.' : "Cette page n'a pas pu s'afficher."}
      </h1>
      <p className={styles.text}>
        {notFound
          ? "L'adresse ne correspond à aucune page de Hublot."
          : "Rechargez la page. Si le problème continue, revenez à l'accueil et réessayez."}
      </p>
      <div className={styles.actions}>
        {!notFound && <Button onClick={() => window.location.reload()}>Recharger la page</Button>}
        <Link to="/">Revenir à l'accueil</Link>
      </div>
    </main>
  );
}
