/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Cible du proxy Vite pour `/api` (lue par `vite.config.ts`). */
  readonly VITE_API_PROXY_TARGET?: string;
  /** `true` : l'API est simulée par MSW, aucun backend n'est nécessaire. */
  readonly VITE_USE_MOCKS?: string;
  /** `true` : la page Studio (`/studio`) est incluse dans le build. */
  readonly VITE_STUDIO?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
