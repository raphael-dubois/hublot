/**
 * Tout ce qui dépend de la plateforme (web ou future application de bureau
 * Tauri 2) est isolé ici. Le reste du frontend ne teste jamais l'environnement
 * directement : il consulte `platform`.
 */

declare global {
  interface Window {
    /** Injecté par Tauri 2 dans la fenêtre de l'application de bureau. */
    __TAURI_INTERNALS__?: unknown;
  }
}

/** Vrai quand le frontend tourne dans l'application de bureau Tauri. */
function detectDesktop(): boolean {
  return typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined;
}

export interface PlatformCapabilities {
  /** Application de bureau (Windows ou macOS) ou navigateur. */
  readonly isDesktop: boolean;
  /** Nom lisible, utilisé dans les badges et messages. */
  readonly name: 'web' | 'desktop';
  /** L'IA locale n'est envisageable que sur l'application de bureau. */
  readonly supportsLocalAi: boolean;
  /** Enregistrement du micro disponible (`getUserMedia` + `AudioWorklet`). */
  readonly supportsVoiceCapture: boolean;
  /** Synthèse vocale du navigateur, utilisée quand le backend n'envoie pas d'audio. */
  readonly supportsSpeechSynthesis: boolean;
}

function detectCapabilities(): PlatformCapabilities {
  const isDesktop = detectDesktop();
  const hasWindow = typeof window !== 'undefined';
  return {
    isDesktop,
    name: isDesktop ? 'desktop' : 'web',
    supportsLocalAi: isDesktop,
    supportsVoiceCapture:
      hasWindow &&
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof window.AudioWorkletNode === 'function',
    supportsSpeechSynthesis: hasWindow && 'speechSynthesis' in window,
  };
}

/** Capacités de la plateforme courante, calculées une fois au chargement. */
export const platform: PlatformCapabilities = detectCapabilities();

/** Déclenche le téléchargement d'un fichier produit côté client (export RGPD). */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Libère l'URL après que le navigateur a démarré le téléchargement.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
