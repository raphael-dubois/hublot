/**
 * Où recevoir ses alertes, dans le backend simulé (contrat, section 4.17). Rien ne part
 * vraiment : le code de l'e-mail est toujours `123456`.
 */
import { http, type HttpHandler } from 'msw';
import type { AlertSettings } from '../../api/types';
import { db, type Owned, type StoredDevice, type StoredEmailAlerts, uuid } from '../db';
import { nowIso, todayIso } from '../time';
import { apiError, authed, errors, json, noContent, param, readJson } from '../toolkit';

const CODE = '123456';
const CODE_MS = 30 * 60_000;
const CODE_TRIES = 5;
const CODES_PER_DAY = 3;
const MAX_DEVICES = 10;
/** Clé publique du serveur : 65 octets en base64url. */
const PUBLIC_KEY = `B${'M'.repeat(86)}`;
const PUSH_SERVICES =
  /^https:\/\/(fcm\.googleapis\.com|[^/@:]+\.(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))\//;

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function emailOf(userId: string): StoredEmailAlerts {
  return ((db().emailAlerts ??= {})[userId] ??= {
    enabled: false,
    confirmed: null,
    code_sent_at: null,
    code_tries: 0,
    codes_on: null,
    codes_sent: 0,
  });
}

function devicesOf(userId: string): Owned<StoredDevice>[] {
  return (db().pushDevices ??= []).filter((device) => device.user_id === userId);
}

/** Vrai si le dernier code envoyé vaut encore quelque chose. */
function codeIsLive(email: StoredEmailAlerts): boolean {
  if (!email.code_sent_at || email.code_tries >= CODE_TRIES) return false;
  return Date.now() - Date.parse(email.code_sent_at) < CODE_MS;
}

function settingsOf(user: { id: string; email: string }): AlertSettings {
  const email = emailOf(user.id);
  const on = email.enabled && email.confirmed === user.email;
  return {
    email: {
      available: true,
      status: on ? 'on' : codeIsLive(email) ? 'pending' : 'off',
      address: user.email,
    },
    push: {
      public_key: PUBLIC_KEY,
      devices: devicesOf(user.id).map(({ id, label, created_at }) => ({ id, label, created_at })),
    },
  };
}

/** Ces réglages dans l'export du compte : ni adresse ni clé d'appareil. */
export function exportedAlerts(user: { id: string; email: string }) {
  const { email, push } = settingsOf(user);
  return { email: email.status, devices: push.devices };
}

export const alertHandlers: HttpHandler[] = [
  http.get(
    '/api/alerts',
    authed(({ user }) => json(settingsOf(user))),
  ),

  http.put(
    '/api/alerts/email',
    authed(async ({ request, user }) => {
      const enabled = (await readJson(request))?.enabled;
      if (typeof enabled !== 'boolean') return errors.validation({ enabled: 'Valeur invalide.' });
      const email = emailOf(user.id);
      if (!enabled || email.confirmed === user.email) {
        Object.assign(email, { enabled, code_sent_at: null });
        return json(settingsOf(user));
      }
      // Un double clic n'envoie pas deux codes.
      const age = Date.now() - Date.parse(email.code_sent_at ?? '');
      if (codeIsLive(email) && email.code_tries === 0 && age < 60_000)
        return json(settingsOf(user));
      const sent = email.codes_on === todayIso() ? email.codes_sent : 0;
      if (sent >= CODES_PER_DAY)
        return apiError(
          409,
          'CONFLICT',
          "Trois codes sont déjà partis aujourd'hui. Réessayez demain.",
        );
      Object.assign(email, {
        code_sent_at: nowIso(),
        code_tries: 0,
        codes_on: todayIso(),
        codes_sent: sent + 1,
      });
      return json(settingsOf(user));
    }),
  ),

  http.post(
    '/api/alerts/email/confirm',
    authed(async ({ request, user }) => {
      const code = textOf((await readJson(request))?.code).replace(/\s/g, '');
      if (!/^\d{6}$/.test(code))
        return errors.validation({ code: 'Le code contient six chiffres.' });
      const email = emailOf(user.id);
      if (!codeIsLive(email))
        return errors.validation({ code: 'Ce code ne vaut plus rien. Demandez-en un autre.' });
      email.code_tries += 1;
      if (code !== CODE) return errors.validation({ code: "Ce n'est pas le bon code." });
      Object.assign(email, { enabled: true, confirmed: user.email, code_sent_at: null });
      return json(settingsOf(user));
    }),
  ),

  http.post(
    '/api/alerts/devices',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      const endpoint = textOf(body?.endpoint);
      const label = textOf(body?.label);
      const keys = (body?.keys ?? {}) as Record<string, unknown>;
      const details: Record<string, string> = {};
      if (!label) details.label = 'Ce champ est obligatoire.';
      if (!PUSH_SERVICES.test(endpoint))
        details.endpoint = 'Hublot ne sait pas envoyer de notifications à ce navigateur.';
      if (String(keys.p256dh).length !== 87 || String(keys.auth).length !== 22)
        details.keys = 'Valeur invalide.';
      if (Object.keys(details).length > 0) return errors.validation(details);

      // Un téléphone n'a qu'un compte : le dernier qui l'a inscrit.
      const others = (db().pushDevices ?? []).filter((device) => device.endpoint !== endpoint);
      if (others.filter((device) => device.user_id === user.id).length >= MAX_DEVICES)
        return errors.validation({
          label: "Vous avez déjà 10 appareils : retirez-en un d'abord.",
        });
      const known = db().pushDevices?.find((device) => device.endpoint === endpoint);
      const device = { id: known?.id ?? uuid(), label, endpoint, created_at: nowIso() };
      db().pushDevices = [...others, { ...device, user_id: user.id }];
      return json(settingsOf(user), 201);
    }),
  ),

  http.delete(
    '/api/alerts/devices/:id',
    authed(({ params, user }) => {
      const id = param(params, 'id');
      if (!devicesOf(user.id).some((device) => device.id === id))
        return errors.notFound('Cet appareil');
      db().pushDevices = db().pushDevices?.filter((device) => device.id !== id);
      return noContent();
    }),
  ),
];
