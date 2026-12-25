/**
 * Infobulle « ? » : l'explication longue d'un titre, d'un champ ou d'un chiffre,
 * à la demande. L'écran garde un texte court, le détail reste à un geste.
 *
 * - Souris : elle s'ouvre au survol et se referme en quittant ; un clic la fixe.
 * - Clavier et toucher : le bouton l'ouvre et la referme, Échap la referme.
 * - Lecteur d'écran : l'explication est annoncée à l'ouverture.
 *
 * Elle s'affiche dans la couche supérieure du navigateur (`popover`) : ni un
 * tableau ni un panneau latéral ne la coupent. Sa pointe, celle de la bulle du
 * logo, désigne le bouton.
 */
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import styles from './InfoTip.module.css';

/** Délais du survol : pas d'ouverture au passage, le temps de rejoindre la bulle. */
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 200;
/** Écart entre la bulle et le bouton, puis entre la bulle et le bord de l'écran. */
const GAP = 10;
const EDGE = 12;
/** Distance entre la pointe et le bord gauche de la bulle, si la place le permet. */
const TAIL = 24;

interface InfoTipProps {
  /** Ce qui est expliqué : nom du bouton pour les lecteurs d'écran. */
  label: string;
  /** Deux ou trois phrases au plus. */
  children: ReactNode;
}

/** Place la bulle sous le bouton, ou au-dessus s'il n'y a pas la place. */
function place(button: HTMLElement, bubble: HTMLElement): void {
  const anchor = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = bubble;
  const center = anchor.left + anchor.width / 2;
  const left = Math.max(EDGE, Math.min(center - TAIL, window.innerWidth - width - EDGE));
  const above =
    anchor.bottom + GAP + height > window.innerHeight - EDGE && anchor.top - GAP - height > EDGE;
  bubble.style.left = `${left}px`;
  bubble.style.top = `${above ? anchor.top - GAP - height : anchor.bottom + GAP}px`;
  bubble.style.setProperty('--tail', `${center - left}px`);
  bubble.dataset.side = above ? 'above' : 'below';
}

export function InfoTip({ label, children }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  /** Vrai quand un clic l'a fixée : quitter le bouton ne la referme plus. */
  const pinned = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const bubbleId = useId();

  const show = (pin: boolean) => {
    window.clearTimeout(timer.current);
    pinned.current = pin;
    setOpen(true);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    pinned.current = false;
    setOpen(false);
  };
  const after = (ms: number, action: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(action, ms);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    const [anchor, floating] = [button.current, bubble.current];
    if (!open || !anchor || !floating) return;
    // Absent des navigateurs anciens : la bulle reste alors dans la page.
    if (typeof floating.showPopover === 'function') floating.showPopover();
    const update = () => place(anchor, floating);
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      pinned.current = false;
      setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    // En premier (phase de capture) : Échap ferme la bulle, pas le panneau
    // latéral qui la contient.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <span
      ref={root}
      className={styles.root}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse') return;
        if (open) window.clearTimeout(timer.current);
        else after(HOVER_OPEN_MS, () => show(false));
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !pinned.current) after(HOVER_CLOSE_MS, hide);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) hide();
      }}
    >
      <button
        ref={button}
        type="button"
        className={styles.button}
        aria-label={`Aide : ${label}`}
        aria-expanded={open}
        aria-controls={bubbleId}
        onClick={() => (open && pinned.current ? hide() : show(true))}
      >
        ?
      </button>
      <span id={bubbleId} role="status">
        {open && (
          <span ref={bubble} popover="manual" className={styles.bubble}>
            {children}
          </span>
        )}
      </span>
    </span>
  );
}
