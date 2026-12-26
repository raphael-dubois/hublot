/**
 * La cloche : combien de nouvelles attendent, ce qu'elles disent, et ce qui se passe
 * quand on en ouvre une. jsdom ne sait pas afficher un `popover` : pour lui, la liste
 * reste cachée.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../api/client';
import { queryKeys } from '../api/keys';
import type { JobSearchDetail, NotificationsOverview } from '../api/types';
import { db } from '../mocks/db';
import { server } from '../mocks/node';
import { loginAsDemo, renderWithProviders } from '../test/utils';
import { AppShell } from './AppShell';
import { NotificationBell } from './NotificationBell';

/** Une recherche faite hier : le serveur a cherché depuis. */
async function searchYesterday(query: string): Promise<string> {
  const search = { query, place: 'Rennes', town_code: '35238', radius_km: 20 };
  const { id } = await api.post<JobSearchDetail>('/job-searches', search);
  const stored = db().savedSearches!.find((known) => known.id === id)!;
  stored.searched_at = new Date(Date.now() - 13 * 3_600_000).toISOString();
  return id;
}

const unread = async () => (await api.get<NotificationsOverview>('/notifications')).unread;
const Address = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};
const open = () =>
  renderWithProviders(
    <>
      <NotificationBell />
      <Address />
    </>,
    { route: '/app' },
  );
const panel = () => within(screen.getByRole('dialog', { hidden: true }));

beforeEach(async () => {
  await loginAsDemo();
});

describe('NotificationBell', () => {
  it('counts what is unread, and leads to the search', async () => {
    const id = await searchYesterday('Comptable');
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Notifications, une non lue' }));
    const link = panel().getByRole('link', { hidden: true });
    expect(link).toHaveTextContent('Non lue : Une nouvelle offre pour « Comptable »');
    expect(link).toHaveTextContent('Comptable expérimenté chez Comète Énergie, à 3 km.');

    await user.click(link);
    expect(screen.getByText(`/app/offers?search=${id}`)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(await unread()).toBe(0);
  });

  it('marks everything as read', async () => {
    await searchYesterday('Comptable');
    await searchYesterday('Acheteur');
    const { user } = open();
    await user.click(await screen.findByRole('button', { name: 'Notifications, 2 non lues' }));
    await user.click(panel().getByRole('button', { name: 'Tout marquer comme lu', hidden: true }));
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    expect(bell).toHaveFocus();
    // Elles restent dans la liste, sans leur repère.
    expect(panel().getAllByRole('link', { hidden: true })).toHaveLength(2);
    expect(panel().queryByText(/Non lue/)).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('says when there is nothing, or when it cannot tell', async () => {
    const { user, queryClient } = open();
    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(
      await panel().findByText('Rien de neuf. Hublot vous préviendra ici.'),
    ).toBeInTheDocument();

    server.use(http.get('/api/notifications', () => HttpResponse.json({}, { status: 500 })));
    await act(() => queryClient.resetQueries({ queryKey: queryKeys.notifications }));
    expect(await panel().findByRole('alert', { hidden: true })).toBeInTheDocument();
  });
});

describe('AppShell arrivals', () => {
  it('tells a screen reader what has just arrived, not what was waiting', async () => {
    await searchYesterday('Comptable');
    const { queryClient } = renderWithProviders(<AppShell />, { route: '/app' });
    // Une cloche dans le rail, une dans la barre du téléphone ; le CSS n'en montre qu'une.
    const bells = await screen.findAllByRole('button', { name: 'Notifications, une non lue' });
    expect(bells).toHaveLength(2);
    expect(screen.queryByText(/Une nouvelle offre/)).not.toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 1000));
    await searchYesterday('Acheteur');
    await act(() => queryClient.refetchQueries({ queryKey: queryKeys.notifications }));
    await waitFor(() =>
      expect(screen.getByText(/^Une nouvelle offre pour « Acheteur »$/)).toHaveAttribute(
        'role',
        'status',
      ),
    );
  });
});
