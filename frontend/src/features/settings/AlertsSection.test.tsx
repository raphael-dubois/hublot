/**
 * Tests de la section Alertes : le code qui active les e-mails, et ce qui est proposé
 * selon l'appareil.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AlertsSection } from './AlertsSection';

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/143.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Version/18.2 Safari/604.1';

const subscription = {
  toJSON: () => ({
    endpoint: 'https://fcm.googleapis.com/fcm/send/a',
    keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
  }),
  unsubscribe: vi.fn(() => Promise.resolve(true)),
};

/** Fait passer jsdom pour un téléphone, avec cette réponse à la question du navigateur. */
function pretendPhone(agent: string, answer: NotificationPermission = 'granted') {
  const pushManager = {
    subscribe: () => Promise.resolve(subscription),
    getSubscription: () => Promise.resolve(subscription),
  };
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: () => Promise.resolve(),
      ready: Promise.resolve({ pushManager }),
      getRegistration: () => Promise.resolve({ pushManager }),
    },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('PushManager', class {});
  const notification = {
    permission: 'default',
    requestPermission: () => Promise.resolve((notification.permission = answer)),
  };
  vi.stubGlobal('Notification', notification);
}

beforeEach(async () => {
  await loginAsDemo();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  window.localStorage.clear();
});

describe('AlertsSection', () => {
  it('turns the e-mail on once the code is copied', async () => {
    const { user } = renderWithProviders(<AlertsSection />);
    const email = await screen.findByRole('switch', { name: 'Un e-mail le matin' });
    expect(email).not.toBeChecked();

    await user.click(email);
    const code = await screen.findByLabelText('Code reçu par e-mail');
    expect(code).toHaveFocus();
    expect(email).toHaveAccessibleDescription('Un code est parti à alex@example.com.');

    await user.type(code, '12');
    await user.click(screen.getByRole('button', { name: 'Confirmer' }));
    expect(code).toHaveAccessibleDescription(/Le code contient six chiffres\./);
    await user.clear(code);
    await user.type(code, '654321{Enter}');
    await waitFor(() => expect(code).toHaveAccessibleDescription(/Ce n'est pas le bon code\./));

    // Un autre code : le champ se vide, et un message le dit.
    await user.click(screen.getByRole('button', { name: 'Renvoyer un code' }));
    await waitFor(() =>
      expect(screen.getAllByText('Un code est parti à alex@example.com.')).toHaveLength(2),
    );
    expect(code).toHaveValue('');
    expect(code).not.toHaveAccessibleDescription(/bon code/);
    await user.click(code);
    await user.paste('123 456');
    await user.click(screen.getByRole('button', { name: 'Confirmer' }));

    expect(await screen.findByText('Vos e-mails sont activés.')).toBeInTheDocument();
    expect(code).not.toBeInTheDocument();
    expect(email).toBeChecked();
    expect(email).toHaveFocus();

    // L'adresse a dit oui : la suite n'est plus qu'un interrupteur.
    await user.click(email);
    await waitFor(() => expect(email).not.toBeChecked());
    await user.click(email);
    await waitFor(() => expect(email).toBeChecked());
    expect(screen.queryByLabelText('Code reçu par e-mail')).not.toBeInTheDocument();
  });

  it('comes back with a message when the mail does not leave', async () => {
    const message = "Hublot n'arrive pas à envoyer d'e-mail pour le moment.";
    server.use(
      http.put('/api/alerts/email', () =>
        HttpResponse.json(
          { error: { code: 'MAIL_UNAVAILABLE', message, details: null } },
          { status: 503 },
        ),
      ),
    );
    const { user } = renderWithProviders(<AlertsSection />);
    const email = await screen.findByRole('switch', { name: 'Un e-mail le matin' });
    await user.click(email);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(email).not.toBeChecked();
  });

  it('only explains the phone on a computer, and hides the e-mail without a mail server', async () => {
    server.use(
      http.get('/api/alerts', () =>
        HttpResponse.json({
          email: { available: false, status: 'off', address: 'alex@example.com' },
          push: { public_key: 'key', devices: [] },
        }),
      ),
    );
    renderWithProviders(<AlertsSection />);
    expect(
      await screen.findByText("Ouvrez cette page sur votre téléphone pour l'ajouter."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter ce téléphone' })).not.toBeInTheDocument();
  });

  it('adds this phone, then removes it', async () => {
    pretendPhone(ANDROID);
    const { user } = renderWithProviders(<AlertsSection />);
    await user.click(await screen.findByRole('button', { name: 'Ajouter ce téléphone' }));

    const phone = await screen.findByRole('listitem');
    expect(within(phone).getByText('Chrome sur Android')).toBeInTheDocument();
    expect(within(phone).getByText('Ce téléphone')).toBeInTheDocument();
    expect(await screen.findByText('Ce téléphone recevra vos alertes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter ce téléphone' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sur votre téléphone' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Retirer Chrome sur Android' }));
    expect(await screen.findByText('Chrome sur Android ne recevra plus rien.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ajouter ce téléphone' })).toBeInTheDocument();
  });

  it('says what to do when the browser refuses', async () => {
    pretendPhone(ANDROID, 'denied');
    const { user } = renderWithProviders(<AlertsSection />);
    await user.click(await screen.findByRole('button', { name: 'Ajouter ce téléphone' }));
    expect(await screen.findByText(/Vous avez bloqué les notifications/)).toBeInTheDocument();
  });

  it('has nothing to offer to an account that cannot search for offers', async () => {
    await api.post('/auth/register', {
      email: 'sam@example.com',
      password: 'un-mot-de-passe',
      display_name: 'Sam',
    });
    renderWithProviders(<AlertsSection />);
    expect(
      await screen.findByText(/La recherche d'offres n'est pas ouverte à votre compte\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sur votre téléphone/)).not.toBeInTheDocument();
  });

  it('starts with the home screen on an iPhone', async () => {
    pretendPhone(IPHONE);
    renderWithProviders(<AlertsSection />);
    expect(await screen.findByText(/Touchez Partager/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter ce téléphone' })).not.toBeInTheDocument();
  });
});
