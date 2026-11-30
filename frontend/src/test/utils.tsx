/**
 * Utilitaires des tests de composants : rendu avec les providers de
 * l'application (TanStack Query, toasts, routeur en mémoire) et connexion au
 * compte de démonstration du backend simulé.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { api } from '../api/client';
import type { User } from '../api/types';
import { ToastProvider } from '../design/components/Toast';
import { DEMO_ACCOUNT } from '../mocks/db';

export function renderWithProviders(
  ui: ReactElement,
  { route = '/', ...options }: RenderOptions & { route?: string } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const user = userEvent.setup();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
    options,
  );
  return { ...result, user, queryClient };
}

/** Ouvre une session sur le compte de démonstration (cookie simulé par MSW). */
export function loginAsDemo(): Promise<User> {
  return api.post<User>(
    '/auth/login',
    { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password },
    { skipSessionGuard: true },
  );
}
