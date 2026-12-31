/**
 * Ce que la page Offres écrit : les critères de départ, la réponse de Hublot, les
 * lignes d'une offre, les mots surlignés de l'annonce et les adresses des autres
 * sites. Fonctions pures.
 */
import type {
  ContractType,
  JobCriteria,
  JobOffer,
  JobSearch,
  JobSite,
  Profile,
} from '../../api/types';
import { daysFromToday, formatRelativeDay, todayValue } from '../../lib/dates';
import { contractTypeLabels, jobSiteLabels } from '../../lib/labels';
import { listFr } from '../../lib/typography';
import { splitBlocks } from '../assistant/answerBlocks';

/** Dans une annonce, le seul contrat hors de la liste est l'intérim. */
export const offerContractLabels: Record<ContractType, string> = {
  ...contractTypeLabels,
  other: 'Intérim',
};

/** Ordres de la liste. Dans l'adresse, le premier est celui par défaut. */
export const OFFER_ORDERS = ['recent', 'near', 'match'] as const;
export type OfferOrder = (typeof OFFER_ORDERS)[number];

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Première recherche : le cap de la personne. Plusieurs contrats visés : tous. */
export function criteriaFrom(profile: Profile): JobCriteria {
  const [contract = null, another] = profile.contract_types;
  return {
    query: profile.target_role ?? '',
    place: profile.location,
    town_code: null,
    radius_km: null,
    contract_type: another ? null : contract,
    posted_within_days: 30,
    sites: [],
  };
}

/** « CDI, Rennes, 20 km, depuis 7 jours, 2 sites » : ce que le nom ne dit pas. */
export function criteriaText({ name, criteria }: Pick<JobSearch, 'name' | 'criteria'>): string {
  const { query, place, radius_km: radius, contract_type, posted_within_days: days } = criteria;
  return [
    name !== query && query,
    contract_type && offerContractLabels[contract_type],
    place ?? 'toute la France',
    radius && `${radius} km`,
    days === 1 ? 'depuis hier' : days < 30 && `depuis ${days} jours`,
    criteria.sites.length > 0 && sitesText(criteria.sites),
  ]
    .filter(Boolean)
    .join(', ')
    .replace(/^./, (first) => first.toUpperCase());
}

/** « Comptable, 2 nouvelles offres, CDI, Rennes, 20 km » : la recherche, à l'oreille. */
export function spokenText(search: JobSearch): string {
  const { name, new_offers: fresh } = search;
  const news = fresh > 0 && `${fresh} ${plural(fresh, 'nouvelle offre', 'nouvelles offres')}`;
  return [name, news, criteriaText(search)].filter(Boolean).join(', ');
}

/** « Tous les sites », « LinkedIn », « 2 sites ». */
export function sitesText(sites: readonly JobSite[]): string {
  const [only, another] = sites;
  if (!only) return 'Tous les sites';
  return another ? `${sites.length} sites` : jobSiteLabels[only];
}

/** Bouton qui ouvre une offre : la lecture y ramène le focus. */
export const offerButtonId = (id: string) => `offre-${id}`;

/**
 * Réponse à la recherche : « 12 offres répondent à votre recherche, 26 s'en
 * approchent. » S'il en existe d'autres (`truncated`), elle ne prétend pas le
 * contraire. Aucune des deux : il ne reste que des offres gardées par un agent avant que la
 * recherche ne change.
 */
export function answerText(exact: number, close: number, truncated = false): string {
  if (truncated && exact > 1) return `Voici les ${exact} offres les plus récentes.`;
  if (exact === 0 && close === 0)
    return 'Aucune offre ne répond à votre recherche. Les offres gardées restent là.';
  const approach = `${close} ${plural(close, "s'en approche", "s'en approchent")}`;
  if (exact === 0) return `Aucune offre exacte, mais ${approach}.`;
  const answer = plural(
    exact,
    'Une offre répond à votre recherche',
    `${exact} offres répondent à votre recherche`,
  );
  return close > 0 ? `${answer}, ${approach}.` : `${answer}.`;
}

/** « Acme, Voiron, à 22 km » : l'employeur, puis où est le poste. */
export function whereText({ company, location, distance_km: distance }: JobOffer): string {
  return [company, location, distance && `à ${distance} km`].filter(Boolean).join(', ');
}

/** « CDI, hybride, 42 000 à 50 000 € par an » : seulement ce que l'annonce dit. */
export function factsText({ contract_type, remote_policy, salary }: JobOffer): string {
  const remote = { onsite: 'sur site', hybrid: 'hybride', remote: 'télétravail complet' };
  return [
    contract_type && offerContractLabels[contract_type],
    remote_policy && remote[remote_policy],
    salary && salary.charAt(0).toLowerCase() + salary.slice(1),
  ]
    .filter(Boolean)
    .join(', ')
    .replace(/^./, (first) => first.toUpperCase());
}

const EMPLOYER = "Site de l'employeur";

/** « sur LinkedIn ». */
export function onSite(site: string): string {
  return site === EMPLOYER ? "sur le site de l'employeur" : `sur ${site}`;
}

/** « Hier sur LinkedIn ». */
export function seenText({ posted_on, site }: Pick<JobOffer, 'posted_on' | 'site'>): string {
  if (!posted_on) return `Vue ${onSite(site)}`;
  // Une annonce de cette nuit peut porter la date de demain, vue des Antilles.
  const day = formatRelativeDay(daysFromToday(posted_on) > 0 ? todayValue() : posted_on);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${onSite(site)}`;
}

/** Les trois listes de la page, dans l'ordre où elles se lisent. */
export function grouped(offers: readonly JobOffer[], reasons: ReadonlyMap<string, unknown>) {
  const others = offers.filter(({ id }) => !reasons.has(id));
  return {
    kept: offers.filter(({ id }) => reasons.has(id)),
    exact: others.filter(({ exact }) => exact),
    close: others.filter(({ exact }) => !exact),
  };
}

/** « Cite Rust, Docker et 2 autres ». */
export function citedText(skills: readonly string[]): string {
  const shown = skills.length > 3 ? skills.slice(0, 2) : skills;
  const others = skills.length - shown.length;
  return `Cite ${listFr(others > 0 ? [...shown, `${others} autres`] : shown)}`;
}

/** Les plus récentes d'abord, les plus proches, ou celles qui citent le plus de compétences. */
export function inOrder(offers: readonly JobOffer[], order: OfferOrder): JobOffer[] {
  if (order === 'recent') return [...offers];
  // Le tri est stable : à égalité, les plus récentes restent devant.
  if (order === 'match') return offers.toSorted((a, b) => b.skills.length - a.skills.length);
  // Une annonce qui ne dit pas où est le poste passe après les autres.
  const far = (offer: JobOffer) => offer.distance_km ?? Number.MAX_SAFE_INTEGER;
  return offers.toSorted((a, b) => far(a) - far(b));
}

// ---------------------------------------------------------------------------
// L'annonce et son surligneur
// ---------------------------------------------------------------------------

export type AdvertBlock =
  | { kind: 'title'; text: string }
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: string[] };

/** « Vos missions », « Profil recherché : » : court, sans point ni valeur après « : ». */
function isTitle(line: string | undefined): boolean {
  return (
    line !== undefined && line.length <= 60 && !/[.!?,;…]$|:\s*\S/.test(line) && /\p{L}/u.test(line)
  );
}

/** Titres, paragraphes et listes de l'annonce, qui arrive en texte brut. */
export function advertBlocks(text: string): AdvertBlock[] {
  const blocks = splitBlocks(text);
  return blocks.flatMap((block, i): AdvertBlock[] => {
    if (block.kind === 'list') return [block];
    const [first, ...rest] = block.lines;
    // Un titre annonce la suite. Plusieurs lignes courtes de suite sont une liste.
    const announces = rest.length > 0 ? !isTitle(rest[0]) : i < blocks.length - 1;
    if (!first || !isTitle(first) || !announces) return [block];
    const title: AdvertBlock = { kind: 'title', text: first.replace(/\s*:$/, '') };
    return rest.length > 0 ? [title, { kind: 'paragraph', lines: rest }] : [title];
  });
}

export interface Piece {
  text: string;
  /** Une compétence de la personne : à surligner. */
  skill: boolean;
}

/** Minuscules sans accent, un caractère pour un caractère : les positions restent. */
function plain(text: string): string {
  return Array.from({ length: text.length }, (_, i) =>
    text.charAt(i).normalize('NFD').charAt(0).toLowerCase().charAt(0),
  ).join('');
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Découpe l'annonce autour des compétences qu'elle cite, en mots entiers. */
export function highlighted(text: string, skills: readonly string[]): Piece[] {
  const words = skills
    .map((skill) => plain(skill.trim()))
    .filter(Boolean)
    // « Node.js » avant « Node » : le plus long l'emporte.
    .sort((a, b) => b.length - a.length)
    .map((skill) => skill.split(/\s+/).map(escaped).join('[^\\p{L}\\p{N}]+'));
  if (words.length === 0) return [{ text, skill: false }];

  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const pieces: Piece[] = [];
  let end = 0;
  for (const match of plain(text).matchAll(pattern)) {
    if (match.index > end) pieces.push({ text: text.slice(end, match.index), skill: false });
    end = match.index + match[0].length;
    pieces.push({ text: text.slice(match.index, end), skill: true });
  }
  if (end < text.length) pieces.push({ text: text.slice(end), skill: false });
  return pieces;
}

// ---------------------------------------------------------------------------
// Les autres sites
// ---------------------------------------------------------------------------

export interface SiteLink {
  name: string;
  url: string;
}

/** La même recherche, ouverte sur les autres sites. */
export function siteLinks(query: string, place: string | null): SiteLink[] {
  const remote = /t[ée]l[ée]travail|remote|distance/i.test(place ?? '');
  const words = remote ? `${query} télétravail` : query;
  const where = remote || !place ? 'France' : place;
  const link = (name: string, address: string, params: Record<string, string>): SiteLink => ({
    name,
    url: `${address}?${new URLSearchParams(params).toString()}`,
  });
  return [
    link('LinkedIn', 'https://www.linkedin.com/jobs/search/', { keywords: words, location: where }),
    link('Indeed', 'https://fr.indeed.com/jobs', { q: words, l: where }),
    link('HelloWork', 'https://www.hellowork.com/fr-fr/emploi/recherche.html', {
      k: words,
      l: where,
    }),
    link('Welcome to the Jungle', 'https://www.welcometothejungle.com/fr/jobs', {
      query: words,
      aroundQuery: where,
    }),
    // France Travail ne reconnaît pas un lieu écrit en toutes lettres : il rejoint
    // les mots cherchés.
    link('France Travail', 'https://candidat.francetravail.fr/offres/recherche', {
      motsCles: where === 'France' ? words : `${words} ${where}`,
    }),
  ];
}
