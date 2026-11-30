/**
 * Route racine : restauration du défilement entre les pages, puis la page courante.
 */
import { Outlet, ScrollRestoration } from 'react-router';

export function RootLayout() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}
