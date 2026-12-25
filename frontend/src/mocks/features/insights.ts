/**
 * Bilan de la recherche du backend simulé (contrat, section 4.10). Les règles
 * sont celles du backend (`hublot-core`, `domain/search_review.rs`).
 */
import { http, type HttpHandler } from 'msw';
import type { Application, SearchGroup, SearchReview } from '../../api/types';
import { db } from '../db';
import { authed, json } from '../toolkit';

const RATE_MIN_SENT = 3;
const BEST_MIN_SENT = 4;
const BEST_MIN_INTERVIEWS = 3;
const BEST_MARGIN = 0.25;

function rateOf(interviews: number, sent: number): number | null {
  return sent < RATE_MIN_SENT ? null : Math.round((100 * interviews) / sent);
}

function scoreLevel({ match_analysis }: Application) {
  if (!match_analysis) return 'none';
  if (match_analysis.score >= 70) return 'high';
  return match_analysis.score >= 40 ? 'medium' : 'low';
}

/** Vrai si, même avec un entretien de moins, le groupe dépasserait nettement l'ensemble. */
function standsOut(group: SearchGroup<string>, sent: number, interviews: number): boolean {
  return (
    group.key !== 'none' &&
    group.sent >= BEST_MIN_SENT &&
    group.interviews >= BEST_MIN_INTERVIEWS &&
    (group.interviews - 1) / group.sent - interviews / sent >= BEST_MARGIN
  );
}

function reviewOf(userId: string): SearchReview {
  const s = db();
  const sent = s.applications.filter((a) => a.user_id === userId && a.status !== 'wishlist');
  const invited = (a: Application) =>
    ['interview', 'offer', 'accepted'].includes(a.status) ||
    s.realInterviews.some((i) => i.user_id === userId && i.application_id === a.id);
  const interviews = sent.filter(invited).length;

  const groupBy = <K extends string>(keyOf: (a: Application) => K): SearchGroup<K>[] =>
    [...new Set(sent.map(keyOf))]
      .map((key) => {
        const group = sent.filter((a) => keyOf(a) === key);
        const met = group.filter(invited).length;
        return {
          key,
          sent: group.length,
          interviews: met,
          rate: rateOf(met, group.length),
        };
      })
      // Ce qui marche le mieux d'abord ; ce qui manque de données à la fin.
      .sort(
        (a, b) =>
          Number(a.key === 'none') - Number(b.key === 'none') ||
          (b.rate ?? -1) - (a.rate ?? -1) ||
          b.sent - a.sent ||
          a.key.localeCompare(b.key),
      );
  const by_source = groupBy((a) => a.source ?? 'none');
  const by_contract_type = groupBy((a) => a.contract_type ?? 'none');
  const levels = ['high', 'medium', 'low', 'none'];
  const by_score = groupBy(scoreLevel).sort(
    (a, b) => levels.indexOf(a.key) - levels.indexOf(b.key),
  );

  const candidates = [
    ...by_source.map((group) => ({ dimension: 'source' as const, ...group })),
    ...by_contract_type.map((group) => ({ dimension: 'contract_type' as const, ...group })),
    ...by_score.map((group) => ({ dimension: 'score' as const, ...group })),
  ];
  const [best] = candidates
    .filter((group) => standsOut(group, sent.length, interviews))
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || b.sent - a.sent);

  return {
    sent: sent.length,
    waiting: sent.filter((a) => a.status === 'applied' && !invited(a)).length,
    interviews,
    offers: sent.filter((a) => a.status === 'offer' || a.status === 'accepted').length,
    rejected: sent.filter((a) => a.status === 'rejected').length,
    interview_rate: rateOf(interviews, sent.length),
    by_source,
    by_contract_type,
    by_score,
    best: best ? { dimension: best.dimension, key: best.key } : null,
  };
}

export const insightHandlers: HttpHandler[] = [
  http.get(
    '/api/stats/search',
    authed(({ user }) => json(reviewOf(user.id))),
  ),
];
