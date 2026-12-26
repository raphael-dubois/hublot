/**
 * La cloche : ce que Hublot a trouvé pendant que la personne était ailleurs. Elle dit
 * combien de nouvelles attendent ; l'ouvrir montre les dernières, et chacune mène à sa
 * page.
 *
 * La liste s'affiche dans la couche supérieure du navigateur (`popover`), au-dessus de
 * la page et sans la bloquer. Les textes viennent du serveur : ce sont les mêmes que
 * sur un téléphone.
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useNotifications, useReadNotifications } from '../api/notifications';
import type { Notification } from '../api/types';
import { BellIcon } from '../design/components/icons';
import { ErrorState, LoadingState } from '../design/components/States';
import { useDismiss } from '../design/components/useDismiss';
import { formatSince } from '../lib/dates';
import { errorMessage } from '../lib/errors';
import { frenchSpacing } from '../lib/typography';
import styles from './NotificationBell.module.css';

export function NotificationBell() {
  const notifications = useNotifications();
  const read = useReadNotifications();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const unread = notifications.data?.unread ?? 0;

  useLayoutEffect(() => {
    // Absent des navigateurs anciens : la liste reste alors dans la page.
    if (open && typeof panel.current?.showPopover === 'function') panel.current.showPopover();
  }, [open]);
  useDismiss(open, root, () => {
    // Le focus ne se perd pas avec la liste.
    if (panel.current?.contains(document.activeElement)) button.current?.focus();
    setOpen(false);
  });

  return (
    <div
      ref={root}
      className={styles.root}
      onBlur={(event) => {
        // Tabulation au-delà de la liste. Sans cible, c'est la fenêtre qui perd le focus.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className={styles.bell}
        aria-label={unread > 0 ? `Notifications, ${unreadText(unread)}` : 'Notifications'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <BellIcon size={20} />
        {unread > 0 && (
          <span className={`${styles.count} tabular`} aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          popover="manual"
          role="dialog"
          aria-labelledby={`${id}-title`}
          className={styles.panel}
        >
          <div className={styles.head}>
            <h2 id={`${id}-title`} className={styles.heading}>
              Notifications
            </h2>
            {unread > 0 && (
              <button
                type="button"
                className={styles.readAll}
                disabled={read.isPending}
                onClick={() => {
                  // Ce bouton disparaît avec la dernière non lue.
                  button.current?.focus();
                  read.mutate(undefined);
                }}
              >
                Tout marquer comme lu
              </button>
            )}
          </div>
          {notifications.isPending && <LoadingState />}
          {notifications.isError && (
            <ErrorState
              message={errorMessage(notifications.error)}
              onRetry={() => void notifications.refetch()}
            />
          )}
          {notifications.data?.items.length === 0 && (
            <p className={styles.empty}>Rien de neuf. Hublot vous préviendra ici.</p>
          )}
          <ul className={styles.list}>
            {notifications.data?.items.map((item) => (
              <Item
                key={item.id}
                notification={item}
                onOpen={() => {
                  if (!item.read_at) read.mutate(item.id);
                  setOpen(false);
                }}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function unreadText(count: number): string {
  return count === 1 ? 'une non lue' : `${count} non lues`;
}

function Item({ notification, onOpen }: { notification: Notification; onOpen: () => void }) {
  const { title, body, link, created_at, read_at } = notification;
  return (
    <li>
      <Link
        to={link}
        className={styles.item}
        data-unread={read_at === null || undefined}
        onClick={onOpen}
      >
        <span className={styles.title}>
          {read_at === null && <span className="visually-hidden">Non lue : </span>}
          {frenchSpacing(title)}
        </span>
        <span>{frenchSpacing(body)}</span>
        <span className={styles.when}>{formatSince(created_at)}</span>
      </Link>
    </li>
  );
}
