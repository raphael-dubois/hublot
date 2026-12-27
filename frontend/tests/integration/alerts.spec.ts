/**
 * Alertes sur le téléphone contre le vrai backend, avec le vrai service worker. Le
 * serveur de cette suite n'envoie rien (`PUSH_DEMO`), et aucun service de notifications
 * n'est joint : l'accord du navigateur est joué, avec de vraies clés.
 */
import type { AlertSettings } from '../../src/api/types';
import { api, expect, registerAndOnboard, test } from './helpers';

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  permissions: ['notifications'],
  userAgent:
    'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',
});

test('a phone registers, then shows what the server sends', async ({ page, context }) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), 'needs a server that sends nothing');
  await page.addInitScript(() => {
    const encode = (bytes: ArrayBuffer) =>
      btoa(String.fromCharCode(...new Uint8Array(bytes)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
    const subscribe = async () => {
      const curve = { name: 'ECDH', namedCurve: 'P-256' };
      const { publicKey } = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
      const p256dh = encode(await crypto.subtle.exportKey('raw', publicKey));
      const auth = encode(crypto.getRandomValues(new Uint8Array(16)).buffer);
      const endpoint = `https://fcm.googleapis.com/fcm/send/${auth}`;
      return { toJSON: () => ({ endpoint, keys: { p256dh, auth } }) };
    };
    Object.defineProperty(PushManager.prototype, 'subscribe', { value: subscribe });
    // Sans écran, Chromium dit toujours que les notifications sont refusées.
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
  });
  await registerAndOnboard(page);
  await page.goto('/app/settings?section=alerts');

  // Ce serveur n'a pas de courrier : l'e-mail n'est pas proposé.
  const add = page.getByRole('button', { name: 'Ajouter ce téléphone' });
  await expect(add).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Un e-mail le matin' })).toBeHidden();
  await add.tap();
  await expect(page.getByText('Ce téléphone recevra vos alertes.')).toBeVisible();
  const { push } = await api<AlertSettings>(page, 'get', '/api/alerts');
  expect(push.devices.map((device) => device.label)).toEqual(['Chrome sur Android']);

  // Le script des notifications est installé, et affiche ce qui arrive. Sans écran,
  // Chromium n'affiche rien : la demande est notée à la place.
  const [worker] = context.serviceWorkers();
  await worker.evaluate(`
    self.registration.showNotification = async (title, { data }) => (self.shown = [title, data]);
    const message = { title: '2 nouvelles offres', body: 'Chez Acme.', link: '/app/offers' };
    self.dispatchEvent(new PushEvent('push', { data: JSON.stringify(message) }));
  `);
  await expect
    .poll(() => worker.evaluate('self.shown'))
    .toEqual(['2 nouvelles offres', { link: '/app/offers' }]);

  await page.getByRole('button', { name: 'Retirer Chrome sur Android' }).tap();
  await expect(add).toBeVisible();
  const after = await api<AlertSettings>(page, 'get', '/api/alerts');
  expect(after.push.devices).toEqual([]);
});
