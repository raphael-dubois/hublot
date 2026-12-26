/**
 * Notifications gardées par le backend simulé, comme la table du même nom : d'autres
 * fonctions de Hublot y écrivent, sans savoir qui les lira.
 */
import type { Notification } from '../api/types';
import { db, type Owned, uuid } from './db';
import { nowIso } from './time';

export function notificationsOf(userId: string): Owned<Notification>[] {
  return (db().notifications ??= []).filter((item) => item.user_id === userId);
}

/** Écrit une notification à la place de celle qui attendait encore pour la même page. */
export function writeNotification(
  userId: string,
  fresh: Pick<Notification, 'kind' | 'title' | 'body' | 'link'>,
) {
  const others = (db().notifications ?? []).filter(
    ({ user_id, kind, link, read_at }) =>
      user_id !== userId || kind !== fresh.kind || link !== fresh.link || read_at !== null,
  );
  const notification = { ...fresh, id: uuid(), created_at: nowIso(), read_at: null };
  db().notifications = [{ ...notification, user_id: userId }, ...others];
}

/** La personne a ouvert cette page : ses notifications sont lues. */
export function readPage(userId: string, link: string) {
  for (const item of notificationsOf(userId)) if (item.link === link) item.read_at ??= nowIso();
}

/** Cette page n'existe plus. */
export function forgetPage(userId: string, link: string) {
  db().notifications = db().notifications?.filter(
    (item) => item.user_id !== userId || item.link !== link,
  );
}
