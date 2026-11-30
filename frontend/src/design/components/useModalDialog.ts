/**
 * Pilotage d'un élément `<dialog>` natif en mode modal.
 */
import { useEffect, useRef } from 'react';

/** Ouvre ou ferme un `<dialog>` en mode modal (repli sur l'attribut `open` hors navigateur). */
export function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);
  return ref;
}
