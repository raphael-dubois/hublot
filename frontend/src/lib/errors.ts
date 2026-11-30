/**
 * Message d'erreur affichable à partir de n'importe quelle erreur (les
 * `ApiError` portent déjà le message français du backend).
 */

/** Message d'erreur lisible à partir de n'importe quelle erreur. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Une erreur inattendue est survenue. Réessayez dans un instant.';
}
