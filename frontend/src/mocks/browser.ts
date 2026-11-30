/**
 * Démarrage de MSW dans le navigateur, quand `VITE_USE_MOCKS=true`.
 * Le module n'est importé qu'à la demande (import dynamique dans `main.tsx`),
 * il n'alourdit donc pas le build de production.
 */
import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';

export const worker = setupWorker(...handlers);

/** Active l'API simulée ; les requêtes hors `/api` passent normalement. */
export async function startMockApi(): Promise<void> {
  await worker.start({
    onUnhandledFrame: 'bypass',
    quiet: true,
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
}
