/**
 * Referme ce qui flotte au-dessus de la page (infobulle, notifications) : un clic
 * ailleurs, ou Échap.
 */
import { type RefObject, useEffect, useEffectEvent } from 'react';

export function useDismiss(
  open: boolean,
  /** Ce qui flotte et le bouton qui l'ouvre. */
  root: RefObject<HTMLElement | null>,
  onDismiss: () => void,
): void {
  const dismiss = useEffectEvent(onDismiss);
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    // En premier (phase de capture) : Échap ferme ce qui flotte, pas le panneau
    // latéral qui le contient.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, root]);
}
