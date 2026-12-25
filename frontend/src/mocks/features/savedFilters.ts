/**
 * Filtres enregistrés du backend simulé (contrat, section 4.5).
 */
import { http, type HttpHandler } from 'msw';
import type { SavedFilter } from '../../api/types';
import { FILTER_PARAMS, parseFilter } from '../applicationFilter';
import { db, type Owned, uuid } from '../db';
import { nowIso } from '../time';
import { apiError, authed, errors, json, noContent, param, readJson, strip } from '../toolkit';
import { searchable, Validator } from '../validation';

const MAX_SAVED_FILTERS = 20;
const REQUIRED = 'Ce champ est obligatoire.';

function filtersOf(userId: string): Owned<SavedFilter>[] {
  return (db().savedFilters ??= []).filter((filter) => filter.user_id === userId);
}

/** Vérifie le nom et les critères, lus comme ceux de la liste des candidatures. */
function readFields(body: Record<string, unknown>, current?: SavedFilter) {
  const v = new Validator({ name: current?.name, query: current?.query, ...body });
  const name = v.requiredString('name', REQUIRED, 60);
  const query = v.requiredString('query', REQUIRED, 2048);
  if (v.ok) {
    const params = new URLSearchParams(query);
    const known = [...params.keys()].every((key) => FILTER_PARAMS.includes(key));
    if (!known || parseFilter(params).error) v.fail('query', 'Ces filtres ne sont pas reconnus.');
  }
  return { fields: { name, query }, error: v.ok ? null : errors.validation(v.details) };
}

function nameTaken(userId: string, name: string, exceptId?: string): Response | null {
  const taken = filtersOf(userId).some(
    (filter) => filter.id !== exceptId && filter.name.toLowerCase() === name.toLowerCase(),
  );
  return taken ? apiError(409, 'CONFLICT', 'Un de vos filtres porte déjà ce nom.') : null;
}

export const savedFilterHandlers: HttpHandler[] = [
  http.get(
    '/api/saved-filters',
    authed(({ user }) => {
      const items = filtersOf(user.id)
        .sort((a, b) => (searchable(a.name) < searchable(b.name) ? -1 : 1))
        .map(strip);
      return json({ items, total: items.length });
    }),
  ),

  http.post(
    '/api/saved-filters',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const { fields, error } = readFields(body);
      if (error) return error;
      if (filtersOf(user.id).length >= MAX_SAVED_FILTERS)
        return errors.validation({
          name: "Vous avez déjà 20 filtres enregistrés : supprimez-en un d'abord.",
        });
      const conflict = nameTaken(user.id, fields.name);
      if (conflict) return conflict;
      const now = nowIso();
      const filter = { id: uuid(), user_id: user.id, ...fields, created_at: now, updated_at: now };
      (db().savedFilters ??= []).push(filter);
      return json(strip(filter), 201);
    }),
  ),

  http.patch(
    '/api/saved-filters/:id',
    authed(async ({ request, params, user }) => {
      const filter = filtersOf(user.id).find((item) => item.id === param(params, 'id'));
      if (!filter) return errors.notFound('Ce filtre');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const { fields, error } = readFields(body, filter);
      if (error) return error;
      const conflict = nameTaken(user.id, fields.name, filter.id);
      if (conflict) return conflict;
      Object.assign(filter, fields, { updated_at: nowIso() });
      return json(strip(filter));
    }),
  ),

  http.delete(
    '/api/saved-filters/:id',
    authed(({ params, user }) => {
      const id = param(params, 'id');
      const s = db();
      if (!filtersOf(user.id).some((filter) => filter.id === id))
        return errors.notFound('Ce filtre');
      s.savedFilters = (s.savedFilters ?? []).filter((filter) => filter.id !== id);
      return noContent();
    }),
  ),
];
