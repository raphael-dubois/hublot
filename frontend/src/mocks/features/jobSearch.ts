/**
 * Recherche d'offres du backend simulé (contrat, section 4.15). Les offres sont
 * inventées, comme celles du mode démo du backend (`hublot-core`,
 * `job_search/demo.rs`). Une offre de plus arrive quand la recherche est relancée.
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
  JobSite,
  RemotePolicy,
} from '../../api/types';
import { highlighted } from '../../features/offers/offerText';
import { CONTRACT_TYPES, DEFAULT_RADIUS_KM, JOB_SITES, RADII_KM } from '../../lib/enums';
import { db, defaultProfile, type StoredJobOffer, uuid } from '../db';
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
const REFRESH_HOURS = 12;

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

/** Offres qui répondent à ces critères, de la plus récente à la plus ancienne. */
function invent(criteria: JobCriteria, again: boolean): StoredJobOffer[] {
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
        id: uuid(),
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
        url: `https://example.com/offres/${encodeURIComponent(model.company)}`,
        posted_on: addDays(todayIso(), -model.days),
        exact: model.exact !== false,
        is_new: false,
        hidden: false,
        text: advert(model, title, town),
      };
    });
}

/** Ouverte au premier compte du serveur : ici, celui de la démonstration. */
export function jobSearchAccess(userId: string): JobSearchAccess {
  return db().users[0]?.id === userId ? 'open' : 'reserved';
}

/** Offres exactes que la personne n'a pas encore vues (priorités du jour). */
export function newOffersOf(userId: string): number {
  if (jobSearchAccess(userId) !== 'open') return 0;
  const offers = db().jobSearches?.[userId]?.offers ?? [];
  return offers.filter((offer) => offer.exact && offer.is_new && !offer.hidden).length;
}

/** L'offre avec ce qui la relie à la personne : ses compétences, sa candidature. */
function detail(userId: string, { source: _source, ...offer }: StoredJobOffer): JobOfferDetail {
  const s = db();
  const { skills } = s.profiles[userId] ?? defaultProfile();
  const cites = (skill: string) =>
    highlighted(`${offer.title}\n${offer.text}`, [skill]).some((piece) => piece.skill);
  const application = s.applications.find(
    (a) =>
      a.user_id === userId &&
      (a.offer_url === offer.url || (a.company === offer.company && a.job_title === offer.title)),
  );
  return { ...offer, skills: skills.filter(cites), application_id: application?.id ?? null };
}

function withoutText({ text: _text, ...offer }: JobOfferDetail): JobOffer {
  return offer;
}

function view(userId: string): JobSearch {
  const access = jobSearchAccess(userId);
  const search = access === 'open' ? db().jobSearches?.[userId] : undefined;
  const items = (search?.offers ?? [])
    .filter((offer) => !offer.hidden)
    .toSorted((a, b) => Number(b.exact) - Number(a.exact))
    .map((offer) => withoutText(detail(userId, offer)));
  const age = search ? Date.now() - Date.parse(search.searched_at) : 0;
  return {
    access,
    criteria: search?.criteria ?? null,
    domain: search ? domainOf(search.criteria.query) : null,
    searched_at: search?.searched_at ?? null,
    refresh_due: age >= REFRESH_HOURS * 3_600_000,
    truncated: false,
    items,
    total: items.length,
  };
}

/** Garde le résultat : une offre connue garde son identifiant et ce qu'on en a fait. */
function keep(userId: string, criteria: JobCriteria, watched: boolean) {
  const searches = (db().jobSearches ??= {});
  const known = searches[userId]?.offers ?? [];
  const offers = invent(criteria, !watched).map((offer) => {
    const before = known.find((k) => k.company === offer.company && k.title === offer.title);
    return before
      ? { ...offer, id: before.id, is_new: before.is_new, hidden: before.hidden }
      : { ...offer, is_new: !watched };
  });
  searches[userId] = { criteria, searched_at: nowIso(), offers };
}

const reserved = () =>
  apiError(403, 'JOB_SEARCH_RESERVED', "La recherche d'offres n'est pas ouverte à votre compte.");

export const jobSearchHandlers: HttpHandler[] = [
  http.get(
    '/api/job-search',
    authed(({ user }) => json(view(user.id))),
  ),

  http.put(
    '/api/job-search',
    authed(async ({ request, user }) => {
      await latency(900);
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const query = v.requiredString('query', 'Ce champ est obligatoire.', 120);
      const place = v.optionalString('place', 80) ?? null;
      const town_code = (place && v.optionalString('town_code', 5)) || null;
      if (town_code && !isTown(town_code)) v.fail('town_code', 'Valeur invalide.');
      const radius = Number(body.radius_km ?? DEFAULT_RADIUS_KM);
      if (!RADII_KM.some((km) => km === radius)) v.fail('radius_km', 'Valeur invalide.');
      const contract_type =
        v.enumValue('contract_type', CONTRACT_TYPES, { nullable: true }) ?? null;
      const posted_within_days = Number(body.posted_within_days ?? 30);
      if (!PERIODS.includes(posted_within_days)) v.fail('posted_within_days', 'Valeur invalide.');
      const asked: unknown[] = Array.isArray(body.sites) ? body.sites : [];
      if (asked.some((site) => !JOB_SITES.includes(site as JobSite)))
        v.fail('sites', 'Valeur invalide.');
      if (!v.ok) return errors.validation(v.details);
      const chosen = JOB_SITES.filter((site) => asked.includes(site));
      keep(
        user.id,
        {
          query,
          ...locate(place, town_code, radius),
          contract_type,
          posted_within_days,
          // Tout cocher, c'est ne pas choisir.
          sites: chosen.length === JOB_SITES.length ? [] : chosen,
        },
        true,
      );
      return json(view(user.id));
    }),
  ),

  http.post(
    '/api/job-search/refresh',
    authed(async ({ user }) => {
      await latency(900);
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const search = db().jobSearches?.[user.id];
      if (!search) return errors.notFound('Cette recherche');
      keep(user.id, search.criteria, false);
      return json(view(user.id));
    }),
  ),

  http.post(
    '/api/job-search/seen',
    authed(({ user }) => {
      for (const offer of db().jobSearches?.[user.id]?.offers ?? []) offer.is_new = false;
      return noContent();
    }),
  ),

  http.get(
    '/api/job-offers/:id',
    authed(async ({ params, user }) => {
      await latency(200);
      const offer = findOffer(user.id, param(params, 'id'));
      return offer ? json(detail(user.id, offer)) : errors.notFound('Cette offre');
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
      return json(withoutText(detail(user.id, offer)));
    }),
  ),

  http.post(
    '/api/job-offers/:id/application',
    authed(async ({ params, user }) => {
      await latency(250);
      const offer = findOffer(user.id, param(params, 'id'));
      if (!offer) return errors.notFound('Cette offre');
      const s = db();
      const { application_id } = detail(user.id, offer);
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

function findOffer(userId: string, id: string): StoredJobOffer | undefined {
  return db().jobSearches?.[userId]?.offers.find((offer) => offer.id === id);
}
