/**
 * Domaines du backend simulé : quelques-uns de ceux que connaît le vrai (`hublot-core`,
 * `job_search/domains.rs`), reconnus de la même façon. Un métier n'en est pas un.
 */
import { searchable } from '../validation';

const DOMAINS: Record<string, string> = {
  it: 'informatique',
  informatique: 'informatique',
  cybersecurite: 'cybersécurité',
  'securite informatique': 'cybersécurité',
  data: 'data',
  marketing: 'marketing et communication',
  communication: 'marketing et communication',
  rh: 'ressources humaines',
  'ressources humaines': 'ressources humaines',
  compta: 'comptabilité',
  comptabilite: 'comptabilité',
  logistique: 'logistique et transport',
  btp: 'bâtiment et travaux publics',
};

/** Petits mots, contrat et niveau : « Alternance en comptabilité » nomme un domaine. */
const SILENT =
  /\b(en|dans|de|du|des|d|la|le|les|l|offres?|emplois?|postes?|alternance|alternant|apprenti|apprentissage|stage|stagiaire|cdi|cdd|junior|senior)\b/g;

/** Domaine que toute la recherche nomme, s'il y en a un. */
export function domainOf(query: string): string | null {
  const words = searchable(query)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(SILENT, ' ');
  return DOMAINS[words.trim().replace(/\s+/g, ' ')] ?? null;
}
