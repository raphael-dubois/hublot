/**
 * Racine de l'application : client TanStack Query, routeur, et gestion
 * globale des sessions expirées (cache vidé, retour vers `/login`).
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router/dom';
import { onSessionExpired } from './api/client';
import { queryKeys } from './api/keys';
import { createQueryClient } from './api/queryClient';
import { ToastProvider } from './design/components/Toast';
import { loginUrlFor } from './lib/navigation';
import { router } from './router';

export function App() {
  const [queryClient] = useState(createQueryClient);

  useEffect(() => {
    onSessionExpired(() => {
      queryClient.removeQueries();
      queryClient.setQueryData(queryKeys.me, null);
      const { pathname, search } = router.state.location;
      if (pathname !== '/login')
        void router.navigate(loginUrlFor(pathname, search), { replace: true });
    });
    return () => onSessionExpired(null);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  );
}
