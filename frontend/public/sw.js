/*
 * Les notifications de Hublot sur le téléphone, même quand il est fermé.
 *
 * Ce script n'est installé que si la personne les demande (src/lib/phone.ts). Il ne met
 * rien en cache et ne touche à aucune requête : une nouvelle version de Hublot s'affiche
 * aussitôt.
 */

// Prend la main sur les pages déjà ouvertes, pour pouvoir y ramener la personne.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  const { title, body, link } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      lang: 'fr',
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { link },
      // Une nouvelle plus fraîche sur la même page remplace la précédente, et resonne.
      tag: link,
      renotify: true,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage(event.notification.data.link));
});

/** Ramène Hublot sur la bonne page, ou l'ouvre. Seulement une page de Hublot. */
async function openPage(link) {
  const wanted = new URL(link, self.location.origin);
  const inHublot = wanted.origin === self.location.origin && wanted.pathname.startsWith('/app/');
  const url = inHublot ? wanted.href : '/app';
  const [page] = await self.clients.matchAll({ type: 'window' });
  if (!page) {
    await self.clients.openWindow(url);
    return;
  }
  await page.focus();
  await page.navigate(url);
}
