/**
 * Report des erreurs du serveur dans un formulaire react-hook-form :
 * les détails d'une `VALIDATION_ERROR` s'affichent sous les champs
 * concernés ; toute autre erreur devient un message général.
 */
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { isApiError } from '../api/client';

const GENERIC = 'Une erreur inattendue est survenue. Réessayez dans un instant.';

/**
 * Renvoie le message général à afficher (ou `null` si tout a été placé
 * sous des champs). `fields` liste les noms de champs du formulaire ; un
 * `aliases` permet de relier un champ du contrat à un champ du formulaire.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
  aliases: Partial<Record<string, Path<T>>> = {},
): string | null {
  if (!isApiError(error)) return GENERIC;
  if (error.code !== 'VALIDATION_ERROR' || !error.details) return error.message || GENERIC;

  const leftovers: string[] = [];
  let first = true;
  for (const [key, message] of Object.entries(error.details)) {
    const target = aliases[key] ?? (fields as readonly string[]).find((f) => f === key);
    if (target) {
      setError(target as Path<T>, { type: 'server', message }, { shouldFocus: first });
      first = false;
    } else {
      leftovers.push(message);
    }
  }
  return leftovers.length > 0 ? `${error.message} ${leftovers.join(' ')}` : null;
}
