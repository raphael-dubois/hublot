/**
 * Se déconnecter sur un téléphone lui rend le silence, et le retire du compte.
 */
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { rememberDevice, rememberedDevice } from '../lib/phone';
import { server } from '../mocks/node';
import { loginAsDemo, renderWithProviders } from '../test/utils';
import { useLogout } from './auth';
import { api } from './client';
import type { AlertSettings } from './types';

function SignOut() {
  const logout = useLogout();
  return (
    <button type="button" onClick={() => logout.mutate()}>
      {logout.isSuccess ? 'Parti' : 'Se déconnecter'}
    </button>
  );
}

beforeEach(async () => {
  await loginAsDemo();
  const settings = await api.post<AlertSettings>('/alerts/devices', {
    endpoint: 'https://fcm.googleapis.com/fcm/send/a',
    keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
    label: 'Chrome sur Android',
  });
  rememberDevice(settings.push.devices.at(0)?.id ?? null);
});

afterEach(() => window.localStorage.clear());

it('removes this phone from the account', async () => {
  const { user } = renderWithProviders(<SignOut />);
  await user.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('Parti'));
  expect(rememberedDevice()).toBeNull();
  await loginAsDemo();
  expect((await api.get<AlertSettings>('/alerts')).push.devices).toEqual([]);
});

it('signs out even when the phone cannot be removed', async () => {
  server.use(http.delete('/api/alerts/devices/:id', () => HttpResponse.error()));
  const { user } = renderWithProviders(<SignOut />);
  await user.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('Parti'));
});
