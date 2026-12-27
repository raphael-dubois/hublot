/**
 * Tests de ce que Hublot propose selon le téléphone et le navigateur, et de
 * l'inscription aux notifications.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NoPermissionError,
  phoneLabel,
  phoneState,
  rememberDevice,
  rememberedDevice,
  subscribePhone,
  unsubscribePhone,
} from './phone';

const AGENTS = {
  computer: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/143.0.0.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Version/18.2 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.2 Safari/605.1.15',
};

interface Device {
  agent: keyof typeof AGENTS;
  installed?: boolean;
  touch?: boolean;
  permission?: NotificationPermission;
  /** Réponse de la personne à la question du navigateur. */
  answer?: NotificationPermission;
  manager?: Partial<PushManager>;
}

/** Fait passer jsdom pour cet appareil. */
function pretend({ agent, installed, touch, permission, answer, manager = {} }: Device) {
  const register = vi.fn(() => Promise.resolve());
  const registration = { pushManager: manager };
  vi.stubGlobal('navigator', {
    userAgent: AGENTS[agent],
    maxTouchPoints: touch ? 5 : 0,
    serviceWorker: {
      register,
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: Boolean(installed) }));
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    permission: permission ?? 'default',
    requestPermission: () => Promise.resolve(answer ?? 'granted'),
  });
  return register;
}

const subscription = {
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/a', keys: { p256dh: 'p', auth: 'a' } }),
} as unknown as PushSubscription;

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('phoneState', () => {
  it('offers notifications on a phone only', () => {
    pretend({ agent: 'computer' });
    expect(phoneState()).toBe('computer');
    // Un vrai Mac, puis un iPad qui se présente comme un Mac.
    pretend({ agent: 'ipad' });
    expect(phoneState()).toBe('computer');
    pretend({ agent: 'ipad', touch: true, installed: true });
    expect(phoneState()).toBe('ready');
    pretend({ agent: 'android' });
    expect(phoneState()).toBe('ready');
  });

  it('says what is missing', () => {
    pretend({ agent: 'iphone' });
    expect(phoneState()).toBe('install');
    pretend({ agent: 'iphone', installed: true });
    expect(phoneState()).toBe('ready');
    pretend({ agent: 'android', permission: 'denied' });
    expect(phoneState()).toBe('blocked');
    pretend({ agent: 'android' });
    vi.stubGlobal('navigator', { userAgent: AGENTS.android });
    expect(phoneState()).toBe('unsupported');
  });
});

it('names the device', () => {
  const labels = (['android', 'firefox', 'iphone'] as const).map((agent) => {
    pretend({ agent });
    return phoneLabel();
  });
  pretend({ agent: 'ipad', touch: true });
  expect([...labels, phoneLabel()]).toEqual([
    'Chrome sur Android',
    'Firefox sur Android',
    'Hublot sur iPhone',
    'Hublot sur iPad',
  ]);
});

describe('subscribePhone', () => {
  it('asks the person, then the browser', async () => {
    const subscribe = vi.fn(() => Promise.resolve(subscription));
    const register = pretend({ agent: 'android', manager: { subscribe } });
    await expect(subscribePhone('server-key')).resolves.toEqual({
      endpoint: 'https://fcm.googleapis.com/a',
      keys: { p256dh: 'p', auth: 'a' },
    });
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: 'server-key',
    });
  });

  it('stops when the person does not agree', async () => {
    const register = pretend({ agent: 'android', answer: 'default' });
    await expect(subscribePhone('server-key')).rejects.toBeInstanceOf(NoPermissionError);
    expect(register).not.toHaveBeenCalled();
  });

  it('replaces a subscription made with another server key', async () => {
    const unsubscribe = vi.fn(() => Promise.resolve(true));
    const subscribe = vi
      .fn<PushManager['subscribe']>()
      .mockRejectedValueOnce(new DOMException('another key', 'InvalidStateError'))
      .mockResolvedValueOnce(subscription);
    const getSubscription = () => Promise.resolve({ unsubscribe } as unknown as PushSubscription);
    pretend({ agent: 'android', manager: { subscribe, getSubscription } });
    await expect(subscribePhone('new-key')).resolves.toMatchObject({ keys: { auth: 'a' } });
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});

it('gives the permission back when the person leaves', async () => {
  const unsubscribe = vi.fn(() => Promise.resolve(true));
  const getSubscription = () => Promise.resolve({ unsubscribe } as unknown as PushSubscription);
  pretend({ agent: 'android', manager: { getSubscription } });
  rememberDevice('device-1');
  expect(rememberedDevice()).toBe('device-1');
  await unsubscribePhone();
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(rememberedDevice()).toBeNull();
});
