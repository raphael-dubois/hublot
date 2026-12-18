/**
 * Point d'entrée : styles globaux, thème clair ou sombre, API simulée (si
 * `VITE_USE_MOCKS=true`), puis rendu de l'application.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './design/fonts';
import './design/tokens.css';
import './design/global.css';
import { startThemeSync } from './design/theme';

startThemeSync();

async function enableMockApi(): Promise<void> {
  // Remplacé statiquement par Vite : sans mocks, ce bloc disparaît du build.
  if (import.meta.env.VITE_USE_MOCKS === 'true') {
    const { startMockApi } = await import('./mocks/browser');
    await startMockApi();
  }
}

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element in index.html');

void enableMockApi().then(() => {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
