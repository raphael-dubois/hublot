/**
 * Table des routes. Chaque page est chargée à la demande (`lazy`) pour que
 * la page d'accueil reste légère. Les gardes `RequireAuth`, `RequireOnboarded`
 * et `PublicOnly` sont des routes « layout » sans chemin.
 */
import { createBrowserRouter } from 'react-router';
import { AppShell } from './components/AppShell';
import { ComingSoon } from './components/ComingSoon';
import { FullPageLoader } from './components/FullPageLoader';
import { RootLayout } from './components/RootLayout';
import { RouteError } from './components/RouteError';
import { PublicOnly, RequireAuth, RequireOnboarded } from './features/auth/guards';

export const router = createBrowserRouter([
  {
    Component: RootLayout,
    ErrorBoundary: RouteError,
    HydrateFallback: FullPageLoader,
    children: [
      {
        index: true,
        lazy: {
          Component: async () => (await import('./features/landing/LandingPage')).LandingPage,
        },
      },
      {
        Component: PublicOnly,
        children: [
          {
            path: 'login',
            lazy: { Component: async () => (await import('./features/auth/LoginPage')).LoginPage },
          },
          {
            path: 'register',
            lazy: {
              Component: async () => (await import('./features/auth/RegisterPage')).RegisterPage,
            },
          },
        ],
      },
      {
        path: 'auth/linkedin/done',
        Component: () => <ComingSoon title="Connexion avec LinkedIn" />,
      },
      {
        Component: RequireAuth,
        children: [
          {
            path: 'onboarding',
            lazy: {
              Component: async () =>
                (await import('./features/onboarding/OnboardingPage')).OnboardingPage,
            },
          },
          {
            Component: RequireOnboarded,
            children: [
              {
                path: 'app/interviews/:id',
                Component: () => <ComingSoon title="Salle d'entretien" />,
              },
              {
                path: 'app',
                Component: AppShell,
                children: [
                  {
                    index: true,
                    lazy: {
                      Component: async () =>
                        (await import('./features/dashboard/DashboardPage')).DashboardPage,
                    },
                  },
                  {
                    path: 'applications',
                    lazy: {
                      Component: async () =>
                        (await import('./features/applications/ApplicationsPage')).ApplicationsPage,
                    },
                  },
                  {
                    path: 'applications/:id',
                    lazy: {
                      Component: async () =>
                        (await import('./features/applications/ApplicationDetailPage'))
                          .ApplicationDetailPage,
                    },
                  },
                  {
                    path: 'journal',
                    lazy: {
                      Component: async () =>
                        (await import('./features/journal/JournalPage')).JournalPage,
                    },
                  },
                  {
                    path: 'memory',
                    lazy: {
                      Component: async () =>
                        (await import('./features/memory/MemoryPage')).MemoryPage,
                    },
                  },
                  { path: 'interviews', Component: () => <ComingSoon title="Entretiens" /> },
                  {
                    path: 'interviews/:id/results',
                    Component: () => <ComingSoon title="Résultats" />,
                  },
                  {
                    path: 'settings',
                    lazy: {
                      Component: async () =>
                        (await import('./features/settings/SettingsPage')).SettingsPage,
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        path: '*',
        lazy: { Component: async () => (await import('./components/NotFoundPage')).NotFoundPage },
      },
    ],
  },
]);
