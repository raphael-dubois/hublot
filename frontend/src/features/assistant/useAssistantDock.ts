/**
 * Où se tient Hublot selon la largeur de l'écran : colonne à droite (repliable,
 * choix retenu) sur grand écran, bulle qui ouvre une fenêtre ailleurs.
 */
import { useCallback, useState } from 'react';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { readDocked, writeDocked } from './storage';

/** Largeur à partir de laquelle Hublot prend sa colonne. */
export const DOCK_QUERY = '(min-width: 100rem)';

export type AssistantMode = 'docked' | 'floating' | 'launcher';

export function useAssistantDock() {
  const wide = useMediaQuery(DOCK_QUERY);
  const [docked, setDocked] = useState(readDocked);
  const [floatingOpen, setFloatingOpen] = useState(false);

  const mode: AssistantMode = wide
    ? docked
      ? 'docked'
      : 'launcher'
    : floatingOpen
      ? 'floating'
      : 'launcher';

  const open = useCallback(() => {
    if (wide) {
      setDocked(true);
      writeDocked(true);
    } else {
      setFloatingOpen(true);
    }
  }, [wide]);

  const close = useCallback(() => {
    if (wide) {
      setDocked(false);
      writeDocked(false);
    } else {
      setFloatingOpen(false);
    }
  }, [wide]);

  return { mode, wide, open, close };
}

export type AssistantDock = ReturnType<typeof useAssistantDock>;
