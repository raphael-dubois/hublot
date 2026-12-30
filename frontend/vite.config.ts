/**
 * Configuration Vite : plugin React, serveur de développement sur le port 5173
 * et proxy `/api` vers le backend (une seule origine côté navigateur, donc
 * des cookies de session sans configuration CORS). Les adresses des agents
 * (serveur MCP et accord OAuth) y mènent aussi, comme avec nginx en production.
 */
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8080';
  const proxy = {
    '/api': { target: apiTarget, changeOrigin: false },
    '^/(mcp$|oauth/|\\.well-known/oauth-)': { target: apiTarget, changeOrigin: false },
  };

  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
    build: { sourcemap: true },
  };
});
