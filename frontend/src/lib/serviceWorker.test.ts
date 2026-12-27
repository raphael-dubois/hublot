/**
 * Tests de `public/sw.js`, exécuté tel quel dans un faux service worker : ce qu'il
 * affiche, et où mène un toucher.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import script from '../../public/sw.js?raw';

const ORIGIN = 'https://hublot.example';

interface Page {
  focus: () => Promise<void>;
  navigate: (url: string) => Promise<void>;
}

const showNotification = vi.fn(() => Promise.resolve());
const openWindow = vi.fn(() => Promise.resolve());
const close = vi.fn();
let pages: Page[] = [];
let handlers: Record<string, (event: unknown) => void> = {};

beforeEach(() => {
  vi.clearAllMocks();
  pages = [];
  handlers = {};
  const worker = {
    location: { origin: ORIGIN },
    registration: { showNotification },
    clients: { claim: vi.fn(), matchAll: () => Promise.resolve(pages), openWindow },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      handlers[type] = handler;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
  new Function('self', script)(worker);
});

/** Envoie un événement, et attend ce que le script a promis de finir. */
async function send(type: string, event: object) {
  let work: Promise<unknown> = Promise.resolve();
  handlers[type]?.({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
}

const touch = (link: string) =>
  send('notificationclick', { notification: { close, data: { link } } });

it('shows the message, in the place of an older one about the same page', async () => {
  const message = {
    title: '3 nouvelles offres pour « Comptable »',
    body: 'Comptable général chez Acme.',
    link: '/app/offers?search=1',
  };
  await send('push', { data: { json: () => message } });
  expect(showNotification).toHaveBeenCalledWith(
    message.title,
    expect.objectContaining({ body: message.body, tag: message.link, renotify: true }),
  );
});

it('opens Hublot on the right page', async () => {
  await touch('/app/offers?search=1');
  expect(close).toHaveBeenCalled();
  expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/offers?search=1`);
});

it('brings back a page of Hublot that is already open', async () => {
  const page = { focus: vi.fn(() => Promise.resolve()), navigate: vi.fn(() => Promise.resolve()) };
  pages = [page];
  await touch('/app/offers?search=1');
  expect(page.focus).toHaveBeenCalled();
  expect(page.navigate).toHaveBeenCalledWith(`${ORIGIN}/app/offers?search=1`);
  expect(openWindow).not.toHaveBeenCalled();
});

it('never leaves Hublot', async () => {
  for (const link of ['https://example.com/app/offers', '//example.com/app/', '/login']) {
    await touch(link);
    expect(openWindow).toHaveBeenLastCalledWith('/app');
  }
});
