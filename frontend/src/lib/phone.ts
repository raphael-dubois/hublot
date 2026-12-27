/**
 * Les notifications du téléphone : ce que ce navigateur sait en faire, et son
 * inscription auprès de son service de notifications.
 *
 * Hublot ne les propose que sur un téléphone ou une tablette. Sur un ordinateur, la
 * cloche suffit.
 */
import type { PhoneSubscription } from '../api/types';

/**
 * - `computer` : ce n'est pas un téléphone ;
 * - `install` : un iPhone, où il faut d'abord poser Hublot sur l'écran d'accueil ;
 * - `unsupported` : ce navigateur ne connaît pas les notifications ;
 * - `blocked` : la personne les a refusées dans son navigateur ;
 * - `ready` : il ne manque que son accord.
 */
export type PhoneState = 'computer' | 'install' | 'unsupported' | 'blocked' | 'ready';

/** La personne a fermé la question du navigateur sans dire oui. */
export class NoPermissionError extends Error {}

/** Cet appareil, tel que le serveur le connaît. Retenu sur ce navigateur seulement. */
const DEVICE_KEY = 'hublot.device';

const ANDROID_BROWSERS: [RegExp, string][] = [
  [/SamsungBrowser/, 'Samsung Internet'],
  [/EdgA/, 'Edge'],
  [/OPR/, 'Opera'],
  [/Firefox/, 'Firefox'],
];

/** Un iPad se présente comme un Mac, mais avec un écran tactile. */
function appleDevice(): 'iPhone' | 'iPad' | null {
  if (/iPhone|iPod/.test(navigator.userAgent)) return 'iPhone';
  const touchMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  return /iPad/.test(navigator.userAgent) || touchMac ? 'iPad' : null;
}

export function phoneState(): PhoneState {
  const apple = appleDevice();
  if (!apple && !/Android/.test(navigator.userAgent)) return 'computer';
  if (apple && !window.matchMedia('(display-mode: standalone)').matches) return 'install';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window))
    return 'unsupported';
  return Notification.permission === 'denied' ? 'blocked' : 'ready';
}

/** Nom de cet appareil dans la liste : « Chrome sur Android », « Hublot sur iPhone ». */
export function phoneLabel(): string {
  const apple = appleDevice();
  if (apple) return `Hublot sur ${apple}`;
  const browser = ANDROID_BROWSERS.find(([pattern]) => pattern.test(navigator.userAgent));
  return `${browser?.[1] ?? 'Chrome'} sur Android`;
}

/**
 * Demande l'accord de la personne, puis inscrit ce téléphone. À appeler dès le toucher :
 * Safari refuse une question posée plus tard.
 */
export async function subscribePhone(publicKey: string): Promise<PhoneSubscription> {
  if ((await Notification.requestPermission()) !== 'granted') throw new NoPermissionError();
  // Avec l'API simulée, son service worker occupe la place, et rien ne partirait.
  if (import.meta.env.VITE_USE_MOCKS === 'true') return DEMO_SUBSCRIPTION;
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const { endpoint = '', keys = {} } = (await subscribe(pushManager, publicKey)).toJSON();
  return { endpoint, keys: { p256dh: keys.p256dh ?? '', auth: keys.auth ?? '' } };
}

async function subscribe(manager: PushManager, publicKey: string): Promise<PushSubscription> {
  const options = { userVisibleOnly: true, applicationServerKey: publicKey };
  try {
    return await manager.subscribe(options);
  } catch (error) {
    // La clé du serveur a changé : l'ancienne inscription bloque la nouvelle.
    const old = await manager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return manager.subscribe(options);
  }
}

/** Rend l'accord donné : ce téléphone ne reçoit plus rien, et le serveur l'oubliera. */
export async function unsubscribePhone(): Promise<void> {
  rememberDevice(null);
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  await subscription?.unsubscribe();
}

export function rememberedDevice(): string | null {
  try {
    return window.localStorage.getItem(DEVICE_KEY);
  } catch {
    return null;
  }
}

export function rememberDevice(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(DEVICE_KEY, id);
    else window.localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Stockage inaccessible : l'appareil reste dans la liste, sans être reconnu ici.
  }
}

const DEMO_SUBSCRIPTION: PhoneSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/demo',
  keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) },
};
