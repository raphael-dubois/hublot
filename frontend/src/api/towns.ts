/** Communes de France, proposées pendant la frappe. Elles sont dans Hublot, sur le serveur. */
import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import { api } from './client';
import { queryKeys } from './keys';
import type { Town } from './types';

/** En dessous, le serveur ne propose rien. */
const MIN_LETTERS = 2;
/** Court : la réponse ne quitte pas le serveur de Hublot. */
const PAUSE_MS = 120;

/** « gre » et « gren » : les communes de l'un conviennent encore à l'autre. */
const areClose = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/**
 * Communes qui commencent par ce texte, un nom ou un code postal. `null` tant que la
 * réponse à ce texte n'est pas là. `shown` garde alors celles d'une lettre plus tôt : la
 * liste ne clignote pas pendant la frappe.
 */
export function useTowns(text: string): { towns: Town[] | null; shown: Town[] } {
  const typed = text.trim().toLowerCase();
  const q = useDebouncedValue(typed, PAUSE_MS);
  const isLong = (words: string) => (words.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_LETTERS;
  const { data, isPlaceholderData } = useQuery({
    queryKey: queryKeys.towns(q),
    queryFn: ({ signal }) => api.get<{ items: Town[] }>('/towns', { signal, query: { q } }),
    enabled: isLong(q),
    placeholderData: (previous, query) =>
      areClose(q, String(query?.queryKey.at(-1))) ? previous : undefined,
    // Le découpage change une fois par an.
    staleTime: Infinity,
  });
  if (!isLong(typed)) return { towns: [], shown: [] };
  const towns = data && q === typed && !isPlaceholderData ? data.items : null;
  return { towns, shown: data && areClose(q, typed) ? data.items : [] };
}
