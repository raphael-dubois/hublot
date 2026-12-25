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

/**
 * À poser en `ref` sur le champ à remplir en premier : il a le focus dès que le
 * panneau s'ouvre. `showModal()` le donne à l'élément qui porte l'attribut
 * `autofocus`, que React n'écrit pas ; sa propriété `autoFocus` agit trop tôt,
 * quand le panneau est encore fermé.
 */
export function focusOnOpen(field: HTMLElement | null) {
  field?.setAttribute('autofocus', '');
}
