/**
 * Comparaison de deux annonces du backend simulé (contrat, section 4.5). Les
 * règles et l'avis de démonstration sont ceux du backend (`hublot-core`,
 * `ai/offer_comparison.rs` et `ai/offer_comparison/demo.rs`).
 */
import { http, type HttpHandler } from 'msw';
import type { Application, ContractType, OfferComparison } from '../../api/types';
import { contractTypeLabels, remotePolicyLabels } from '../../lib/labels';
import { db, type Owned, type StoredComparison } from '../db';
import { nowIso } from '../time';
import {
  authed,
  consumeAi,
  errors,
  json,
  latency,
  ownedApplication,
  readJson,
  strip,
} from '../toolkit';
import { Validator } from '../validation';

type Offer = Owned<Application>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Les deux candidatures, toujours rangées dans le même ordre, ou l'erreur à renvoyer. */
function readPair(
  userId: string,
  values: Record<string, unknown>,
  fields: [string, string],
): [Offer, Offer] | Response {
  const v = new Validator(values);
  const ids = fields.map((field) => {
    const id = v.requiredString(field, 'Ce champ est obligatoire.');
    if (id && !UUID.test(id)) v.fail(field, 'Valeur invalide.');
    return id;
  });
  if (ids[0] === ids[1]) v.fail(fields[1], 'Choisissez deux candidatures différentes.');
  if (!v.ok) return errors.validation(v.details);
  const [first, second] = ids.sort().map((id) => ownedApplication(userId, id));
  return first && second ? [first, second] : errors.notFound('Cette candidature');
}

/** Ce qu'un avis a lu : il est périmé dès que l'une des deux candidatures change. */
const read = (offers: [Offer, Offer]) => JSON.stringify(offers);

function view(stored: Owned<StoredComparison>): OfferComparison {
  const { read: seen, ...comparison } = strip(stored);
  const offers = [stored.first_id, stored.second_id].map((id) =>
    ownedApplication(stored.user_id, id),
  );
  return { ...comparison, outdated: seen !== JSON.stringify(offers) };
}

/** Tous les avis d'un compte, pour l'export. */
export function comparisonsOf(userId: string): OfferComparison[] {
  return (db().comparisons ?? []).filter((c) => c.user_id === userId).map(view);
}

function find([first, second]: [Offer, Offer]) {
  return db().comparisons?.find((c) => c.first_id === first.id && c.second_id === second.id);
}

// ---------------------------------------------------------------------------
// Avis du mode démo
// ---------------------------------------------------------------------------

const SCORE_GAP = 5;
const REMOTE_RANK = { onsite: 0, hybrid: 1, remote: 2 };

/** Plus haut montant annuel d'un salaire : « 38-42 k€ », « 38 000 € à 42 000 € ». */
function yearlyPay(salary: string | null): number | null {
  const text = (salary ?? '').toLowerCase().replace(/\s/g, '');
  const unit = text.includes('k') ? 1000 : 1;
  const amounts = (text.match(/\d+/g) ?? [])
    .map((digits) => Number(digits) * unit)
    .filter((amount) => amount >= 10_000 && amount < 1_000_000);
  return amounts.length > 0 ? Math.max(...amounts) : null;
}

type DemoOpinion = Pick<OfferComparison, 'preferred_id' | 'summary' | 'points' | 'questions'>;

/** Positif quand la première l'emporte. Une annonce qui ne dit rien ne perd pas. */
function better(first: number | null, second: number | null, gap = 1): number {
  if (first === null || second === null || Math.abs(first - second) < gap) return 0;
  return Math.sign(first - second);
}

function demoOpinion(first: Offer, second: Offer, sought: ContractType[]): DemoOpinion {
  const offers = [first, second];
  // Deux postes de la même entreprise se distinguent par leur intitulé.
  const sameCompany = first.company === second.company;
  const [a, b] = offers.map((o) => (sameCompany ? o.job_title : o.company)) as [string, string];
  const idOf = (side: number) => (side > 0 ? first.id : side < 0 ? second.id : null);
  const say = (value: (offer: Offer) => string | null | undefined) =>
    `${a} : ${value(first) ?? 'non précisé'}. ${b} : ${value(second) ?? 'non précisé'}.`;
  const compare = (rank: (offer: Offer) => number | null, gap?: number) =>
    better(rank(first), rank(second), gap);

  const criteria = [
    {
      topic: 'Compatibilité',
      comment: say((o) => o.match_analysis && `${o.match_analysis.score} sur 100`),
      side: compare((o) => o.match_analysis?.score ?? null, SCORE_GAP),
    },
    {
      topic: 'Rémunération',
      comment: say((o) => o.salary),
      side: compare((o) => yearlyPay(o.salary)),
    },
    {
      topic: 'Télétravail',
      comment: say((o) => o.remote_policy && remotePolicyLabels[o.remote_policy].toLowerCase()),
      side: compare((o) => (o.remote_policy ? REMOTE_RANK[o.remote_policy] : null)),
    },
    {
      topic: 'Contrat',
      comment: say((o) => o.contract_type && contractTypeLabels[o.contract_type]),
      side: compare((o) => (o.contract_type ? Number(sought.includes(o.contract_type)) : null)),
    },
  ];
  const won = (side: number) =>
    criteria.filter((c) => c.side === side).map((c) => c.topic.toLowerCase());
  const winner = Math.sign(won(1).length - won(-1).length);
  return {
    preferred_id: idOf(winner),
    summary: winner
      ? `${winner > 0 ? a : b} se détache : ${won(winner).join(', ')}.`
      : `Rien ne sépare vraiment ${a} et ${b}.`,
    points: criteria.map(({ topic, comment, side }) => ({
      topic,
      comment,
      preferred_id: idOf(side),
    })),
    questions: [
      ...offers.flatMap((offer) => {
        const name = offer === first ? a : b;
        return [
          offer.salary ? [] : `${name} : quelle est la fourchette de salaire ?`,
          offer.remote_policy ? [] : `${name} : combien de jours de télétravail ?`,
        ].flat();
      }),
      `${a} et ${b} : quelles seraient mes missions ?`,
    ],
  };
}

export const comparisonHandlers: HttpHandler[] = [
  http.get(
    '/api/applications/compare',
    authed(({ request, user }) => {
      const params = Object.fromEntries(new URL(request.url).searchParams);
      const pair = readPair(user.id, params, ['first', 'second']);
      if (pair instanceof Response) return pair;
      const stored = find(pair);
      return json({ comparison: stored ? view(stored) : null });
    }),
  ),

  http.post(
    '/api/applications/compare',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const pair = readPair(user.id, body, ['first_id', 'second_id']);
      if (pair instanceof Response) return pair;
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      const [first, second] = pair;
      const stored: Owned<StoredComparison> = {
        user_id: user.id,
        first_id: first.id,
        second_id: second.id,
        ...demoOpinion(first, second, db().profiles[user.id]?.contract_types ?? []),
        read: read(pair),
        compared_at: nowIso(),
      };
      await latency(2000);
      // Supprimée pendant que l'IA écrivait.
      if (!ownedApplication(user.id, first.id) || !ownedApplication(user.id, second.id))
        return errors.notFound('Cette candidature');
      const others = (db().comparisons ?? []).filter((c) => c !== find(pair));
      db().comparisons = [...others, stored];
      return json(view(stored));
    }),
  ),
];
