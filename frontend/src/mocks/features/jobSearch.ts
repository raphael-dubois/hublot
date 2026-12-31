/**
 * Recherches d'offres du backend simulé (contrat, section 4.15). Les offres sont
 * inventées, comme celles du mode démo du backend (`hublot-core`,
 * `job_search/demo.rs`). Une offre de plus arrive quand une recherche est relancée.
 *
 * Les alertes aussi : le passage que le vrai serveur fait deux fois par jour a lieu ici
 * au moment de lire ce qu'il aurait changé (`passAlerts`).
 */
import { http, type HttpHandler } from 'msw';
import type {
  Application,
  ApplicationSource,
  ContractType,
  JobCriteria,
  JobOffer,
  JobOfferDetail,
  JobSearch,
  JobSearchAccess,
  JobSearchDetail,
  JobSite,
  RemotePolicy,
} from '../../api/types';
import { highlighted } from '../../features/offers/offerText';
import { CONTRACT_TYPES, DEFAULT_RADIUS_KM, JOB_SITES, RADII_KM } from '../../lib/enums';
import {
  db,
  defaultProfile,
  type JobMatch,
  type Owned,
  type StoredJobOffer,
  type StoredJobSearch,
  uuid,
} from '../db';
import { forgetPage, readPage, writeNotification } from '../notifications';
import { addDays, nowIso, todayIso } from '../time';
import {
  apiError,
  authed,
  errors,
  json,
  latency,
  noContent,
  param,
  readJson,
  strip,
} from '../toolkit';
import { Validator } from '../validation';
import { domainOf } from './domains';
import { isTown, locate, neighbour } from './towns';

const PERIODS = [1, 7, 30];
export const MAX_SEARCHES = 10;
const HOUR_MS = 3_600_000;
const REFRESH_HOURS = 12;
/** Une alerte part après « presque » douze heures. */
const ALERT_HOURS = 11.5;
/** La même recherche relancée dans la minute renvoie le résultat gardé. */
const SAME_RESULT_MS = 60_000;

interface Model {
  company: string;
  /** Suite de l'intitulé : « Comptable » donne « Comptable confirmé (H/F) ». */
  title: string;
  site: string;
  site_key: JobSite;
  source: ApplicationSource;
  contract: ContractType;
  remote: RemotePolicy | null;
  salary: string | null;
  tools: string;
  days: number;
  /** Distance de la commune cherchée, en kilomètres : au moins, au plus. */
  distance: readonly [number, number];
  exact?: false;
  /** N'arrive qu'à la recherche suivante. */
  late?: true;
}

const MODELS: Model[] = [
  {
    company: 'Atelier Nova',
    title: '(H/F)',
    site: 'LinkedIn',
    site_key: 'linkedin',
    source: 'linkedin',
    contract: 'cdi',
    remote: 'hybrid',
    salary: '42 000 à 50 000 € par an',
    tools: 'Rust, PostgreSQL et Docker',
    days: 0,
    distance: [0, 0],
  },
  {
    company: 'Comète Énergie',
    title: 'expérimenté (H/F)',
    site: 'HelloWork',
    site_key: 'hellowork',
    source: 'other',
    contract: 'cdi',
    remote: 'hybrid',
    salary: null,
    tools: 'Rust, Kubernetes et SQL',
    days: 0,
    distance: [3, 5],
    late: true,
  },
  {
    company: 'Banque Horizon',
    title: 'confirmé (H/F)',
    site: 'HelloWork',
    site_key: 'hellowork',
    source: 'other',
    contract: 'cdi',
    remote: null,
    salary: '38 000 à 44 000 € par an',
    tools: 'Java, SQL et la gestion de projet',
    days: 1,
    distance: [6, 10],
  },
  {
    company: 'Maison Colibri',
    title: '- Alternance',
    site: 'Welcome to the Jungle',
    site_key: 'welcome_to_the_jungle',
    source: 'welcome_to_the_jungle',
    contract: 'apprenticeship',
    remote: 'onsite',
    salary: null,
    tools: 'Python, Excel et Git',
    days: 3,
    distance: [12, 16],
  },
  {
    company: 'Studio Marée',
    title: 'senior (H/F)',
    site: "Site de l'employeur",
    site_key: 'company_site',
    source: 'company_site',
    contract: 'cdi',
    remote: 'remote',
    salary: '55 000 à 65 000 € par an',
    tools: 'TypeScript, React et Kubernetes',
    days: 6,
    distance: [25, 29],
  },
  {
    company: 'Coopérative du Vallon',
    title: 'en CDD (H/F)',
    site: 'Cadremploi',
    site_key: 'cadremploi',
    source: 'other',
    contract: 'cdd',
    remote: null,
    salary: null,
    tools: 'Excel et la relation client',
    days: 12,
    distance: [21, 24],
  },
  {
    company: 'Groupe Septentrion',
    title: 'polyvalent (H/F)',
    site: 'LinkedIn',
    site_key: 'linkedin',
    source: 'linkedin',
    contract: 'cdi',
    remote: 'hybrid',
    salary: null,
    tools: 'Agile, Jira et Git',
    days: 2,
    distance: [3, 5],
    exact: false,
  },
];

function advert({ company, tools }: Model, title: string, town: string): string {
  return `${company} recherche : ${title}, à ${town}.

Vos missions
- Prendre en charge les demandes de l'équipe, du besoin à la livraison.
- Travailler avec les autres métiers pour choisir la bonne solution.
- Expliquer vos choix et partager ce que vous apprenez.

Votre profil
- Une première expérience réussie sur un poste semblable.
- À l'aise avec ${tools}.
- Vous aimez travailler en équipe.

Offre de démonstration : ce poste n'existe pas.`;
}

/** Ce que le service répond, de la plus récente à la plus ancienne. */
type Found = Omit<StoredJobOffer, 'id' | 'seen' | 'hidden' | 'announced'> &
  Omit<JobMatch, 'offer_id'>;

function invent(criteria: JobCriteria, again: boolean): Found[] {
  // Dans un domaine, un intitulé ne reprend pas le mot cherché.
  const domain = domainOf(criteria.query);
  const typed = criteria.query.charAt(0).toUpperCase() + criteria.query.slice(1);
  const job = domain ? `Chargé de mission ${domain}` : typed;
  const [firstWord = job] = job.split(/\s+/);
  const onlyExact = domain !== null || firstWord === job;
  const { town_code: code, radius_km: radius, sites } = criteria;
  /** Autour d'une commune, une vraie voisine. */
  const spot = (model: Model) =>
    code ? neighbour(code, model.distance) : { name: criteria.place ?? 'Lyon', distance_km: null };
  return MODELS.filter(
    (model) =>
      model.days <= criteria.posted_within_days &&
      (criteria.contract_type ?? model.contract) === model.contract &&
      (spot(model).distance_km ?? 0) <= (radius ?? 0) &&
      (sites.length === 0 || sites.includes(model.site_key)) &&
      (model.exact !== false || !onlyExact) &&
      (!model.late || again),
  )
    .toSorted((a, b) => a.days - b.days)
    .map((model) => {
      const { name: town, distance_km } = spot(model);
      const title = `${model.exact === false ? firstWord : job} ${model.title}`;
      return {
        title,
        company: model.company,
        location: town,
        distance_km,
        contract_type: model.contract,
        remote_policy: model.remote,
        salary: model.salary,
        site: model.site,
        site_key: model.site_key,
        source: model.source,
        url: `https://example.com/offres/${encodeURIComponent(`${model.company} ${title}`)}`,
        posted_on: addDays(todayIso(), -model.days),
        exact: model.exact !== false,
        text: advert(model, title, town),
      };
    });
}

// ---------------------------------------------------------------------------
// Lire
// ---------------------------------------------------------------------------

/** Ouverte au premier compte du serveur : ici, celui de la démonstration. */
export function jobSearchAccess(userId: string): JobSearchAccess {
  return db().users[0]?.id === userId ? 'open' : 'reserved';
}

export function searchesOf(userId: string): Owned<StoredJobSearch>[] {
  return (db().savedSearches ??= []).filter((search) => search.user_id === userId);
}

function offersOf(userId: string): Owned<StoredJobOffer>[] {
  return (db().jobOffers ??= []).filter((offer) => offer.user_id === userId);
}

/** Offres exactes que la personne n'a pas encore vues, dans ces recherches. */
function unseenOf(userId: string, searches: StoredJobSearch[]): StoredJobOffer[] {
  const exact = new Set(
    searches.flatMap(({ found }) => found.filter((m) => m.exact).map((m) => m.offer_id)),
  );
  return offersOf(userId).filter((o) => exact.has(o.id) && !o.seen && !o.hidden);
}

/** Leur nombre, toutes recherches confondues (priorités du jour). */
export function newOffersOf(userId: string): number {
  if (jobSearchAccess(userId) !== 'open') return 0;
  passAlerts(userId);
  return unseenOf(userId, searchesOf(userId)).length;
}

/** L'offre avec ce qui la relie à la personne et, si une recherche l'a trouvée, à elle. */
function offerDetail(
  userId: string,
  { source: _source, seen, announced: _announced, ...offer }: StoredJobOffer,
  match?: JobMatch,
): JobOfferDetail {
  const s = db();
  const { skills } = s.profiles[userId] ?? defaultProfile();
  const cites = (skill: string) =>
    highlighted(`${offer.title}\n${offer.text}`, [skill]).some((piece) => piece.skill);
  const application = s.applications.find(
    (a) =>
      a.user_id === userId &&
      (a.offer_url === offer.url || (a.company === offer.company && a.job_title === offer.title)),
  );
  return {
    ...offer,
    location: match ? match.location : offer.location,
    distance_km: match?.distance_km ?? null,
    exact: match?.exact ?? false,
    is_new: !seen,
    skills: skills.filter(cites),
    application_id: application?.id ?? null,
  };
}

function withoutText({ text: _text, ...offer }: JobOfferDetail): JobOffer {
  return offer;
}

function summary(search: Owned<StoredJobSearch>): JobSearch {
  const { found: _found, user_id: userId, ...kept } = search;
  return {
    ...kept,
    name: displayName(search),
    domain: domainOf(search.criteria.query),
    new_offers: unseenOf(userId, [search]).length,
    refresh_due: age(search) >= REFRESH_HOURS * HOUR_MS,
    truncated: false,
  };
}

const displayName = ({ name, criteria }: StoredJobSearch) => name ?? criteria.query.slice(0, 60);
/** Sans réponse du service, une recherche est à relancer. */
const age = ({ searched_at }: StoredJobSearch) =>
  searched_at === null ? Infinity : Date.now() - Date.parse(searched_at);

/** Offres d'une recherche, avec leur texte : les exactes d'abord. */
function foundBy(search: Owned<StoredJobSearch>): JobOfferDetail[] {
  const offers = offersOf(search.user_id);
  return search.found
    .toSorted((a, b) => Number(b.exact) - Number(a.exact))
    .flatMap((match) => {
      const offer = offers.find((o) => o.id === match.offer_id && !o.hidden);
      return offer ? [offerDetail(search.user_id, strip(offer), match)] : [];
    });
}

export function detail(search: Owned<StoredJobSearch>): JobSearchDetail {
  return { ...summary(search), offers: foundBy(search).map(withoutText) };
}

/** Les recherches dans l'export du compte : le texte de chaque offre y est. */
export function exportedSearches(userId: string) {
  return searchesOf(userId).map((search) => ({ ...summary(search), offers: foundBy(search) }));
}

// ---------------------------------------------------------------------------
// Chercher
// ---------------------------------------------------------------------------

/**
 * Garde le résultat d'une recherche. Une offre déjà connue du compte garde son
 * identifiant et ce que la personne en a fait ; écartée, elle ne revient pas.
 * `watched` : la personne regarde le résultat, rien n'y est nouveau.
 *
 * Une offre gardée par un agent reste dans sa recherche, même si elle n'y répond plus.
 */
export function run(search: Owned<StoredJobSearch>, watched: boolean) {
  const all = (db().jobOffers ??= []);
  const words = db().agentWords ?? [];
  const kept = search.found.filter(({ offer_id }) =>
    words.some((word) => word.offer_id === offer_id),
  );
  search.searched_at = nowIso();
  search.found = invent(search.criteria, !watched).flatMap(({ exact, distance_km, ...offer }) => {
    let known = offersOf(search.user_id).find(
      (o) => o.company === offer.company && o.title === offer.title,
    );
    if (known?.hidden) return [];
    if (known) Object.assign(known, offer, { seen: known.seen || watched });
    else {
      known = {
        ...offer,
        id: uuid(),
        user_id: search.user_id,
        seen: watched,
        hidden: false,
        announced: false,
      };
      all.push(known);
    }
    return [{ offer_id: known.id, location: offer.location, distance_km, exact }];
  });
  for (const match of kept)
    if (!search.found.some(({ offer_id }) => offer_id === match.offer_id))
      search.found.push({ ...match, distance_km: null, exact: false });
  forgetLostOffers(search.user_id);
}

/** Les offres que plus aucune recherche ne trouve s'en vont, sauf écartées ou gardées. */
function forgetLostOffers(userId: string) {
  const found = new Set<string | null>([
    ...searchesOf(userId).flatMap((s) => s.found.map((m) => m.offer_id)),
    ...(db().agentWords ?? []).map((word) => word.offer_id),
  ]);
  db().jobOffers = (db().jobOffers ?? []).filter(
    (offer) => offer.user_id !== userId || offer.hidden || found.has(offer.id),
  );
}

const linkTo = (search: StoredJobSearch) => `/app/offers?search=${search.id}`;

/** Les mêmes phrases que `messages.rs`, dans `hublot-core`. */
function announce(search: Owned<StoredJobSearch>) {
  const offers = unseenOf(search.user_id, [search]);
  const [example] = offers.filter((offer) => !offer.announced);
  if (!example) return;
  const distance = search.found.find((m) => m.offer_id === example.id)?.distance_km;
  const others = offers.length - 1;
  writeNotification(search.user_id, {
    kind: 'new_offers',
    title:
      others === 0
        ? `Une nouvelle offre pour « ${displayName(search)} »`
        : `${offers.length} nouvelles offres pour « ${displayName(search)} »`,
    body: [
      `${example.title.replace(/\s*\(H\/F\)$/, '')} chez ${example.company}`,
      distance ? `, à ${distance} km` : '',
      others === 0 ? '.' : others === 1 ? ', et une autre.' : `, et ${others} autres.`,
    ].join(''),
    link: linkTo(search),
  });
  for (const offer of offers) offer.announced = true;
}

/**
 * Ce que le serveur aurait fait depuis la dernière lecture. Il se tait la nuit ; la
 * démonstration, elle, marche à toute heure.
 */
export function passAlerts(userId: string) {
  if (jobSearchAccess(userId) !== 'open') return;
  for (const search of searchesOf(userId)) {
    if (!search.alerts || age(search) < ALERT_HOURS * HOUR_MS) continue;
    run(search, false);
    announce(search);
  }
}

// ---------------------------------------------------------------------------
// Saisie
// ---------------------------------------------------------------------------

/** Une seule lettre, sauf les langages C et R. */
const isTooShort = (query: string) =>
  /^[\p{L}\p{N}]$/u.test(query.trim()) && !/^[cr]$/i.test(query.trim());

/** Critères saisis ; un critère absent garde la valeur de `current`. */
function readCriteria(
  v: Validator,
  body: Record<string, unknown>,
  current?: JobCriteria,
): JobCriteria {
  const required = 'Ce champ est obligatoire.';
  const query =
    current && !v.has('query') ? current.query : v.requiredString('query', required, 120);
  if (query !== current?.query && isTooShort(query))
    v.fail(
      'query',
      'Une seule lettre ne dit pas quel métier chercher. Seuls les langages C et R font exception.',
    );
  // Le lieu, la commune et la distance vont ensemble : en envoyer un remplace les trois.
  const placed = !current || ['place', 'town_code', 'radius_km'].some((key) => v.has(key));
  const place = (placed ? v.optionalString('place', 80) : current.place) ?? null;
  const town_code = place
    ? ((placed ? v.optionalString('town_code', 5) : current.town_code) ?? null)
    : null;
  if (town_code && !isTown(town_code)) v.fail('town_code', 'Valeur invalide.');
  const radius = Number((placed ? body.radius_km : current.radius_km) ?? DEFAULT_RADIUS_KM);
  if (!RADII_KM.some((km) => km === radius)) v.fail('radius_km', 'Valeur invalide.');
  const contract_type = v.has('contract_type')
    ? (v.enumValue('contract_type', CONTRACT_TYPES, { nullable: true }) ?? null)
    : (current?.contract_type ?? null);
  const posted_within_days = Number(body.posted_within_days ?? current?.posted_within_days ?? 30);
  if (!PERIODS.includes(posted_within_days)) v.fail('posted_within_days', 'Valeur invalide.');
  const asked: unknown[] = Array.isArray(body.sites) ? body.sites : (current?.sites ?? []);
  if (asked.some((site) => !JOB_SITES.includes(site as JobSite)))
    v.fail('sites', 'Valeur invalide.');
  const chosen = JOB_SITES.filter((site) => asked.includes(site));
  return {
    query,
    ...locate(place, town_code, radius),
    contract_type,
    posted_within_days,
    // Tout cocher, c'est ne pas choisir.
    sites: chosen.length === JOB_SITES.length ? [] : chosen,
  };
}

/** Nom saisi. Vide, ou égal aux mots cherchés : la recherche porte ses mots. */
function readName(v: Validator, criteria: JobCriteria): string | null {
  const name = v.optionalString('name', 60) ?? null;
  return name === criteria.query ? null : name;
}

export const same = (a: JobCriteria, b: JobCriteria) => JSON.stringify(a) === JSON.stringify(b);

export const reserved = () =>
  apiError(403, 'JOB_SEARCH_RESERVED', "La recherche d'offres n'est pas ouverte à votre compte.");

const missingSearch = () => errors.notFound('Cette recherche');

const findSearch = (userId: string, id: string) => searchesOf(userId).find((s) => s.id === id);
const findOffer = (userId: string, id: string) => offersOf(userId).find((o) => o.id === id);

export const jobSearchHandlers: HttpHandler[] = [
  http.get(
    '/api/job-searches',
    authed(({ user }) => {
      const access = jobSearchAccess(user.id);
      passAlerts(user.id);
      const items = access === 'open' ? searchesOf(user.id).map(summary) : [];
      return json({ access, la_bonne_alternance: false, items, total: items.length });
    }),
  ),

  http.post(
    '/api/job-searches',
    authed(async ({ request, user }) => {
      await latency(900);
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const criteria = readCriteria(v, body);
      const name = readName(v, criteria);
      const alerts = v.optionalBoolean('alerts') ?? true;
      if (!v.ok) return errors.validation(v.details);
      const known = searchesOf(user.id);
      const twin = known.find(
        (s) => same(s.criteria, criteria) && s.name === name && age(s) < SAME_RESULT_MS,
      );
      if (twin) return json(detail(twin), 201);
      if (known.length >= MAX_SEARCHES)
        return errors.validation({
          name: "Vous avez déjà 10 recherches : supprimez-en une d'abord.",
        });
      const now = nowIso();
      const search: Owned<StoredJobSearch> = {
        id: uuid(),
        user_id: user.id,
        name,
        criteria,
        alerts,
        searched_at: now,
        created_at: now,
        found: [],
      };
      db().savedSearches!.push(search);
      run(search, true);
      return json(detail(search), 201);
    }),
  ),

  http.get(
    '/api/job-searches/:id',
    authed(({ params, user }) => {
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const search = findSearch(user.id, param(params, 'id'));
      return search ? json(detail(search)) : missingSearch();
    }),
  ),

  http.patch(
    '/api/job-searches/:id',
    authed(async ({ request, params, user }) => {
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const search = findSearch(user.id, param(params, 'id'));
      if (!search) return missingSearch();
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const criteria = readCriteria(v, body, search.criteria);
      const name = v.has('name') ? readName(v, criteria) : search.name;
      const alerts = v.optionalBoolean('alerts') ?? search.alerts;
      if (!v.ok) return errors.validation(v.details);
      const again = !same(criteria, search.criteria);
      if (again) await latency(900);
      Object.assign(search, { criteria, name, alerts });
      if (again) run(search, true);
      return json(detail(search));
    }),
  ),

  http.delete(
    '/api/job-searches/:id',
    authed(({ params, user }) => {
      const search = findSearch(user.id, param(params, 'id'));
      if (!search) return missingSearch();
      db().savedSearches = db().savedSearches?.filter((s) => s.id !== search.id);
      forgetLostOffers(user.id);
      forgetPage(user.id, linkTo(search));
      return noContent();
    }),
  ),

  http.post(
    '/api/job-searches/:id/refresh',
    authed(async ({ params, user }) => {
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const search = findSearch(user.id, param(params, 'id'));
      if (!search) return missingSearch();
      await latency(900);
      if (age(search) >= SAME_RESULT_MS) run(search, false);
      return json(detail(search));
    }),
  ),

  http.post(
    '/api/job-searches/:id/seen',
    authed(({ params, user }) => {
      const search = findSearch(user.id, param(params, 'id'));
      if (!search) return missingSearch();
      const shown = new Set(search.found.map((match) => match.offer_id));
      for (const offer of offersOf(user.id)) if (shown.has(offer.id)) offer.seen = true;
      readPage(user.id, linkTo(search));
      return noContent();
    }),
  ),

  http.get(
    '/api/job-offers/:id',
    authed(async ({ params, user }) => {
      await latency(200);
      const offer = findOffer(user.id, param(params, 'id'));
      return offer ? json(offerDetail(user.id, strip(offer))) : errors.notFound('Cette offre');
    }),
  ),

  http.patch(
    '/api/job-offers/:id',
    authed(async ({ request, params, user }) => {
      const offer = findOffer(user.id, param(params, 'id'));
      if (!offer) return errors.notFound('Cette offre');
      const body = await readJson(request);
      if (typeof body?.hidden !== 'boolean')
        return errors.validation({ hidden: 'Valeur invalide.' });
      offer.hidden = body.hidden;
      return json(withoutText(offerDetail(user.id, strip(offer))));
    }),
  ),

  http.post(
    '/api/job-offers/:id/application',
    authed(async ({ params, user }) => {
      await latency(250);
      const offer = findOffer(user.id, param(params, 'id'));
      if (!offer) return errors.notFound('Cette offre');
      const s = db();
      const { application_id } = offerDetail(user.id, strip(offer));
      const existing = s.applications.find((a) => a.id === application_id);
      if (existing) return json(strip(existing));
      const now = nowIso();
      const application: Application = {
        id: uuid(),
        company: offer.company,
        job_title: offer.title,
        contract_type: offer.contract_type,
        source: offer.source,
        offer_url: offer.url,
        offer_text: offer.text,
        location: offer.location,
        remote_policy: offer.remote_policy,
        salary: offer.salary,
        status: 'wishlist',
        applied_at: null,
        follow_up_at: null,
        notes: null,
        match_analysis: null,
        analysis_todo: true,
        created_at: now,
        updated_at: now,
      };
      s.applications.push({ ...application, user_id: user.id });
      return json(application, 201);
    }),
  ),
];
