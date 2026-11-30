/**
 * Table des routes. Chaque page est chargée à la demande (`lazy`) pour que
 * la page d'accueil reste légère. Les gardes `RequireAuth`, `RequireOnboarded`
 * et `PublicOnly` sont des routes « layout » sans chemin.
 */
import { createBrowserRouter } from 'react-router';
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
          { path: 'login', Component: () => <ComingSoon title="Connexion" /> },
          { path: 'register', Component: () => <ComingSoon title="Inscription" /> },
        ],
      },
      {
        path: 'auth/linkedin/done',
        Component: () => <ComingSoon title="Connexion avec LinkedIn" />,
      },
      {
        Component: RequireAuth,
        children: [
          { path: 'onboarding', Component: () => <ComingSoon title="Bienvenue" /> },
          {
            Component: RequireOnboarded,
            children: [
              {
                path: 'app/interviews/:id',
                Component: () => <ComingSoon title="Salle d'entretien" />,
              },
              {
                path: 'app',
                children: [
                  { index: true, Component: () => <ComingSoon title="Tableau de bord" /> },
                  { path: 'applications', Component: () => <ComingSoon title="Candidatures" /> },
                  { path: 'applications/:id', Component: () => <ComingSoon title="Candidature" /> },
                  { path: 'journal', Component: () => <ComingSoon title="Journal de bord" /> },
                  { path: 'memory', Component: () => <ComingSoon title="Mémoire de carrière" /> },
                  { path: 'interviews', Component: () => <ComingSoon title="Entretiens" /> },
                  {
                    path: 'interviews/:id/results',
                    Component: () => <ComingSoon title="Résultats" />,
                  },
                  { path: 'settings', Component: () => <ComingSoon title="Paramètres" /> },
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
