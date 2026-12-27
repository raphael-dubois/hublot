/**
 * Notifications du backend simulé (contrat, section 4.16).
 */
import { http, type HttpHandler } from 'msw';
import { notificationsOf } from '../notifications';
import { nowIso } from '../time';
import { authed, errors, json, noContent, readJson, strip } from '../toolkit';
import { passAlerts } from './jobSearch';

const RECENT = 30;

export const notificationHandlers: HttpHandler[] = [
  http.get(
    '/api/notifications',
    authed(({ user }) => {
      passAlerts(user.id);
      const all = notificationsOf(user.id);
      return json({
        items: all.slice(0, RECENT).map(strip),
        unread: all.filter((item) => item.read_at === null).length,
      });
    }),
  ),

  http.post(
    '/api/notifications/read',
    authed(async ({ request, user }) => {
      const ids = (await readJson(request))?.ids;
      if (ids !== undefined && ids !== null && !Array.isArray(ids))
        return errors.validation({ ids: 'Valeur invalide.' });
      for (const item of notificationsOf(user.id))
        if (!ids || ids.includes(item.id)) item.read_at ??= nowIso();
      return noContent();
    }),
  ),
];
