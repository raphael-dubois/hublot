/**
 * Table des routes. Chaque page est chargée à la demande (`lazy`) pour que
 * la page d'accueil reste légère. Les gardes `RequireAuth`, `RequireOnboarded`
 * et `PublicOnly` sont des routes « layout » sans chemin.
 */
import { type RouteObject, createBrowserRouter } from 'react-router';
import { AppShell } from './components/AppShell';
import { FullPageLoader } from './components/FullPageLoader';
import { RootLayout } from './components/RootLayout';
import { RouteError } from './components/RouteError';
import { PublicOnly, RequireAuth, RequireOnboarded } from './features/auth/guards';

/**
 * Le Studio (`/studio`) n'existe qu'en développement, ou avec `VITE_STUDIO=true`
 * pour une prévisualisation. Vite remplace ces valeurs à la compilation : en
 * production, la route et sa page disparaissent du build.
 */
const studioRoutes: RouteObject[] =
  import.meta.env.DEV || import.meta.env.VITE_STUDIO === 'true'
    ? [
        {
          path: 'studio',
          lazy: {
            Component: async () => (await import('./features/studio/StudioPage')).StudioPage,
          },
        },
      ]
    : [];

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
        lazy: {
          Component: async () =>
            (await import('./features/auth/LinkedinDonePage')).LinkedinDonePage,
        },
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
                lazy: {
                  Component: async () =>
                    (await import('./features/interviews/room/InterviewRoomPage'))
                      .InterviewRoomPage,
                },
              },
              {
                path: 'app/agents/accept',
                lazy: {
                  Component: async () =>
                    (await import('./features/agents/AcceptAgentPage')).AcceptAgentPage,
                },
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
                    path: 'offers',
                    lazy: {
                      Component: async () =>
                        (await import('./features/offers/OffersPage')).OffersPage,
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
                    path: 'applications/compare',
                    lazy: {
                      Component: async () =>
                        (await import('./features/applications/comparison/ComparisonPage'))
                          .ComparisonPage,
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
                  {
                    path: 'skills',
                    lazy: {
                      Component: async () =>
                        (await import('./features/skills/SkillsPage')).SkillsPage,
                    },
                  },
                  {
                    path: 'interviews',
                    lazy: {
                      Component: async () =>
                        (await import('./features/interviews/InterviewsPage')).InterviewsPage,
                    },
                  },
                  {
                    path: 'interviews/:id/results',
                    lazy: {
                      Component: async () =>
                        (await import('./features/interviews/ResultsPage')).ResultsPage,
                    },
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
      ...studioRoutes,
      {
        path: '*',
        lazy: { Component: async () => (await import('./components/NotFoundPage')).NotFoundPage },
      },
    ],
  },
]);
