/**
 * Serveur MSW pour les tests Vitest : mêmes handlers que dans le navigateur.
 */
import { setupServer } from 'msw/node';
import { handlers } from './handlers';

export const server = setupServer(...handlers);
