/**
 * Utilitaires de navigation : retour sûr vers la page demandée avant connexion.
 */

/**
 * Renvoie `next` s'il désigne une page interne (chemin relatif), sinon la
 * destination par défaut. Empêche toute redirection ouverte vers un autre site.
 */
export function safeNext(next: string | null | undefined, fallback = '/app'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return fallback;
  return next;
}

/** Construit `/login?next=...` à partir de l'emplacement courant. */
export function loginUrlFor(pathname: string, search = ''): string {
  return `/login?next=${encodeURIComponent(`${pathname}${search}`)}`;
}
