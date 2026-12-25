/**
 * Lecture d'une annonce collée et candidatures semblables (contrat, section 4.5).
 * Les règles sont celles du backend (`hublot-core`, `ai/offer_reading/demo.rs`
 * et `domain/similar.rs`).
 */
import { http, type HttpHandler } from 'msw';
import type {
  Application,
  ApplicationSummary,
  ContractType,
  ExtractedOffer,
  RemotePolicy,
} from '../../api/types';
import { db } from '../db';
import { authed, consumeAi, errors, json, latency, readJson } from '../toolkit';
import { searchable, Validator } from '../validation';

const MAX_SIMILAR = 5;

// ---------------------------------------------------------------------------
// Lecture d'une annonce (réponse du mode démo)
// ---------------------------------------------------------------------------

/** Mots à majuscule qui se suivent : « Océane Logistique ». */
const NAME = "(\\p{Lu}[\\p{L}\\p{N}'’&-]*(?: \\p{Lu}[\\p{L}\\p{N}'’&-]*)*)";
const HIRES =
  '(?:recrute|recherche|cherche|recrutons|recherchons|cherchons) (?:une?(?:\\(e\\))?|son|sa) ';

const COMPANY = [
  /^[ \t]*(?:entreprise|société|company)[ \t]*:[ \t]*(\S.*)$/im,
  new RegExp(`(?<!\\p{L})[Cc]hez ${NAME}`, 'u'),
  new RegExp(`(?<!\\p{L})(?!Nous |On |Il |Elle )${NAME} ${HIRES}`, 'u'),
];
const TITLE = /^[ \t]*(?:poste|intitulé|intitulé du poste|job title)[ \t]*:[ \t]*(\S.*)$/im;
const TITLE_IN_SENTENCE = new RegExp(
  `${HIRES}(.+?)(?= (?:pour|chez|en|à|au|afin|qui|avec|dans|basée?) |[,.;:!?](?:\\s|$)|$)`,
  'imu',
);
const CITY = [
  /^[ \t]*(?:lieu|localisation|location)[ \t]*:[ \t]*(\S.*)$/im,
  new RegExp(
    `(?:[Bb]asée?|[Ss]ituée?|[Bb]ureaux|[Pp]oste|CDI|CDD|[Ss]tage|[Aa]lternance) à ${NAME}`,
    'u',
  ),
  new RegExp(`${HIRES}[^.\\n]*? à ${NAME}`, 'u'),
];

const CONTRACT =
  /(?<!\p{L})(cdi|cdd|stage|stagiaire|alternance|alternant|apprentissage|freelance)(?!\p{L})/iu;
const CONTRACT_OF: Record<string, ContractType> = {
  cdi: 'cdi',
  cdd: 'cdd',
  stage: 'internship',
  stagiaire: 'internship',
  alternance: 'apprenticeship',
  alternant: 'apprenticeship',
  apprentissage: 'apprenticeship',
  freelance: 'freelance',
};

/** Du plus précis au plus vague : « pas de télétravail » avant « télétravail ». */
const REMOTE: [RegExp, RemotePolicy][] = [
  [/(?:pas de|sans) télétravail/i, 'onsite'],
  [/100 ?% télétravail|télétravail (?:complet|total)|full remote/i, 'remote'],
  [/hybride|télétravail/i, 'hybrid'],
  [/présentiel|sur site/i, 'onsite'],
];

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const found = pattern.exec(text)?.[1];
    if (found) return found;
  }
  return null;
}

/** La première ligne, quand elle ressemble à un titre et non à une phrase. */
function titleLine(text: string): string | null {
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  if (!line || line.length > 90 || line.includes(':') || line.endsWith('.')) return null;
  return new RegExp(HIRES, 'u').test(line) ? null : line;
}

/** Premier montant qui peut être un salaire : un ticket restaurant à 9 € n'en est pas un. */
function salary(text: string): string | null {
  const amounts = text.replaceAll('euros', '€').match(/\d(?:[\dkK€.,à–-]|[^\S\n])*€/g) ?? [];
  return amounts.find((a) => /k/i.test(a) || a.replace(/\D/g, '').length >= 4) ?? null;
}

/** Retire « (H/F) » et ses variantes, puis ramène le texte à une ligne. */
function tidy(value: string | null): string | null {
  const text = (value ?? '')
    .replace(/(?<!\p{L})\(?[HFMWDX](?: ?\/ ?[HFMWDX])+\)?(?!\p{L})/giu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,|–-]+|[\s,|–-]+$/g, '');
  return text === '' ? null : text;
}

const capitalized = (text: string | null) => text && text.charAt(0).toUpperCase() + text.slice(1);

export function readOffer(text: string): ExtractedOffer {
  const contract = CONTRACT.exec(text)?.[1]?.toLowerCase();
  return {
    company: tidy(firstMatch(text, COMPANY)),
    job_title: tidy(
      firstMatch(text, [TITLE]) ??
        titleLine(text) ??
        capitalized(firstMatch(text, [TITLE_IN_SENTENCE])),
    ),
    contract_type: contract ? (CONTRACT_OF[contract] ?? null) : null,
    location: tidy(firstMatch(text, CITY)),
    remote_policy: REMOTE.find(([clue]) => clue.test(text))?.[1] ?? null,
    salary: tidy(salary(text)),
  };
}

// ---------------------------------------------------------------------------
// Candidatures semblables
// ---------------------------------------------------------------------------

type Offer = Pick<Application, 'company' | 'job_title' | 'offer_url'>;

const LEGAL_FORMS = new Set(
  'sas sasu sarl sa eurl snc scop gmbh ltd inc llc groupe group'.split(' '),
);
const IGNORED = new Set(
  (
    'de du des d la le les l un une et en a au aux pour cdi cdd h f m w x nb e s se euse ne ere ' +
    'iere rice trice ve ive fe'
  ).split(' '),
);
const TRACKING = /^(?:utm_.*|trk|trackingid|refid|gclid|fbclid)$/i;

function plainWords(text: string): string[] {
  return searchable(text)
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter(Boolean);
}

function companyKey(company: string): string {
  const words = plainWords(company.replaceAll('.', ''));
  return words.filter((word) => !LEGAL_FORMS.has(word)).join('') || words.join(' ');
}

/** Racine d'un mot : ni le féminin ni le pluriel ne changent un métier. */
function root(word: string): string {
  const singular = word.replace(/s$/, '');
  if (/(?:euse|trice|ive)$/.test(singular))
    return singular
      .replace(/euse$/, 'eur')
      .replace(/trice$/, 'teur')
      .replace(/ive$/, 'if');
  return singular.replace(/e+$/, '').replace(/(.)\1$/, '$1');
}

function titleWords(title: string): Set<string> {
  const words = plainWords(title)
    .join(' ')
    .replaceAll('back end', 'backend')
    .replaceAll('front end', 'frontend')
    .replaceAll('full stack', 'fullstack')
    .split(' ');
  return new Set(words.filter((word) => word && !IGNORED.has(word)).map(root));
}

/** Les mêmes mots, ou tous ceux de l'un (deux au moins) dans l'autre. */
function closeTitles(a: Set<string>, b: Set<string>): boolean {
  const [short, long] = a.size <= b.size ? [a, b] : [b, a];
  const included = [...short].every((word) => long.has(word));
  return included && short.size > 0 && (short.size === long.size || short.size >= 2);
}

/** Adresse sans paramètre de suivi ni barre finale ; `null` pour une page d'accueil. */
function address(url: string | null): string | null {
  const parts = /^https?:\/\/(?:www\.)?([^/?#]+)([^?#]*)\??([^#]*)/i.exec(url?.trim() ?? '');
  if (!parts) return null;
  const [, host = '', path = '', query = ''] = parts;
  const kept = query.split('&').filter((p) => p && !TRACKING.test(p.split('=')[0] ?? ''));
  const page = path.replace(/\/+$/, '');
  return page || kept.length > 0 ? `${host.toLowerCase()}${page}?${kept.sort().join('&')}` : null;
}

export function looksLikeSameOffer(a: Offer, b: Offer): boolean {
  const link = address(a.offer_url);
  if (link !== null && link === address(b.offer_url)) return true;
  const company = companyKey(a.company);
  return (
    company !== '' &&
    company === companyKey(b.company) &&
    closeTitles(titleWords(a.job_title), titleWords(b.job_title))
  );
}

function summary(application: Application): ApplicationSummary {
  return {
    id: application.id,
    company: application.company,
    job_title: application.job_title,
    contract_type: application.contract_type,
    source: application.source,
    location: application.location,
    remote_policy: application.remote_policy,
    salary: application.salary,
    status: application.status,
    applied_at: application.applied_at,
    follow_up_at: application.follow_up_at,
    score: application.match_analysis?.score ?? null,
    has_offer_text: application.offer_text !== null,
    analysis_todo: application.analysis_todo,
    created_at: application.created_at,
    updated_at: application.updated_at,
  };
}

export const offerReadingHandlers: HttpHandler[] = [
  http.post(
    '/api/applications/extract',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const text = v.requiredString('text', 'Ce champ est obligatoire.', 50000);
      if (!v.ok) return errors.validation(v.details);
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(1600);
      return json(readOffer(text));
    }),
  ),

  http.get(
    '/api/applications/similar',
    authed(({ request, user }) => {
      const query = new URL(request.url).searchParams;
      const wanted: Offer = {
        company: query.get('company') ?? '',
        job_title: query.get('job_title') ?? '',
        offer_url: query.get('offer_url'),
      };
      const items = db()
        .applications.filter((a) => a.user_id === user.id && looksLikeSameOffer(wanted, a))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, MAX_SIMILAR)
        .map(summary);
      return json({ items, total: items.length });
    }),
  ),
];
