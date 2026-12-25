/**
 * Priorités du jour et bilan de la recherche (contrat, section 4.10).
 */
import { http, type HttpHandler } from 'msw';
import { reviewOf } from '../searchReview';
import { authed, json } from '../toolkit';

export const insightHandlers: HttpHandler[] = [
  http.get(
    '/api/stats/search',
    authed(({ user }) => json(reviewOf(user.id))),
  ),
];
