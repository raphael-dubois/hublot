/**
 * Notifications éphémères (« Enregistré », « Candidature supprimée »).
 * Annoncées aux lecteurs d'écran par une région `aria-live`.
 *
 * Une confirmation trace sa coche, avec quelques étincelles Ciré ; une erreur
 * montre la bulle de Hublot, sa dernière ligne réduite à un point rouge, sans secousse
 * (DESIGN.md, section 7).
 * Ces signes sont décoratifs : le message dit tout.
 */
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { DrawnCheck } from '../../components/DrawnCheck';
import { SpeechMark } from '../../components/SpeechMark';
import styles from './Toast.module.css';
import { ToastContext, type ToastApi } from './toastContext';
import { CloseIcon, InfoIcon } from './icons';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

const DURATION_MS = 5000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback(
    (id: number) => setItems((list) => list.filter((t) => t.id !== id)),
    [],
  );

  const push = useCallback(
    (tone: ToastTone, message: string) => {
      const id = nextId.current++;
      setItems((list) => [...list.slice(-2), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), DURATION_MS);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push('success', m),
      error: (m) => push('error', m),
      info: (m) => push('info', m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.viewport} role="status" aria-live="polite">
        {items.map((toast) => (
          <div key={toast.id} className={styles.toast} data-tone={toast.tone}>
            {toast.tone === 'success' && <DrawnCheck size={20} className={styles.sign} />}
            {toast.tone === 'error' && (
              <SpeechMark state="error" tone="solid" size={26} className={styles.sign} />
            )}
            {toast.tone === 'info' && <InfoIcon size={20} className={styles.sign} />}
            <p>{toast.message}</p>
            <button
              type="button"
              className={styles.close}
              onClick={() => dismiss(toast.id)}
              aria-label="Fermer la notification"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
