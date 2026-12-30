/**
 * Typographie française : espaces insécables avant la ponctuation haute, à
 * l'intérieur des guillemets et entre un nombre et son unité, pour qu'un « ? » ou un
 * « km » ne se retrouve jamais seul en début de ligne. Appliquée aux textes affichés en grand (citations,
 * sous-titres du recruteur), y compris ceux renvoyés par le backend.
 */

const NARROW_NBSP = ' ';
const NBSP = ' ';

export function frenchSpacing(text: string): string {
  return text
    .replace(/\s+([?!;])/g, `${NARROW_NBSP}$1`)
    .replace(/\s+:/g, `${NBSP}:`)
    .replace(/«\s*/g, `«${NBSP}`)
    .replace(/\s*»/g, `${NBSP}»`)
    .replace(/(\d) (?=(km|€|%))/g, `$1${NBSP}`);
}

const listFormat = new Intl.ListFormat('fr');

/** « Kubernetes, Rust et Anglais ». */
export function listFr(items: readonly string[]): string {
  return listFormat.format(items);
}

/** Met un texte entre guillemets français, avec les espaces insécables. */
export function quoteFr(text: string): string {
  return frenchSpacing(`« ${text} »`);
}

/** « de Claude », « d'Ada » : pour un nom propre. */
export function ofFr(name: string): string {
  return /^[aeiouyàâäéèêëîïôöùûü]/i.test(name) ? `d'${name}` : `de ${name}`;
}
