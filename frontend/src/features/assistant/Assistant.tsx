/**
 * Hublot, l'assistant, dans la coque de l'application (DESIGN.md, section 5) :
 * - grand écran (≥ 100rem) : une colonne à droite, dans l'espace laissé libre
 *   par le contenu, que l'on peut replier en orbe ; le choix est retenu ;
 * - écran plus étroit : l'orbe flotte en bas à droite et ouvre une fenêtre ;
 * - téléphone (< 48rem) : la fenêtre prend tout l'écran.
 *
 * La conversation reste la même d'un mode à l'autre. La salle d'entretien, hors
 * de la coque, n'a pas d'assistant.
 */
import { type KeyboardEvent, useEffect, useId, useRef } from 'react';
import { useLocation } from 'react-router';
import { Orb } from '../../components/Orb';
import styles from './Assistant.module.css';
import { AssistantPanel } from './AssistantPanel';
import { pageContextFor } from './pageContext';
import type { AssistantDock } from './useAssistantDock';
import { type AssistantChat, useAssistantChat } from './useAssistantChat';

/** Annonce en texte de ce que fait l'orbe (elle-même décorative). */
function announcement(chat: AssistantChat): string {
  switch (chat.phase) {
    case 'thinking':
      return 'Hublot réfléchit.';
    case 'speaking':
      return 'Hublot répond.';
    case 'done': {
      const last = chat.messages[chat.messages.length - 1];
      return last?.role === 'assistant'
        ? `Hublot a répondu : ${last.content}`
        : 'Hublot a répondu.';
    }
    default:
      return '';
  }
}

export function Assistant({ dock }: { dock: AssistantDock }) {
  const { pathname } = useLocation();
  const page = pageContextFor(pathname);
  const chat = useAssistantChat(page.ref);
  const titleId = useId();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  // Le focus suit la personne : dans la zone d'écriture à l'ouverture, sur
  // l'orbe à la fermeture. Rien ne bouge au premier affichage.
  const focusAfter = useRef<'composer' | 'launcher' | null>(null);

  useEffect(() => {
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === 'composer') composerRef.current?.focus();
    else if (target === 'launcher') launcherRef.current?.focus();
  }, [dock.mode]);

  const open = () => {
    focusAfter.current = 'composer';
    dock.open();
  };
  const close = () => {
    focusAfter.current = 'launcher';
    dock.close();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && dock.mode === 'floating') {
      event.stopPropagation();
      close();
    }
  };

  const panel = (variant: 'docked' | 'floating', closeLabel: string) => (
    <AssistantPanel
      chat={chat}
      page={page}
      variant={variant}
      titleId={titleId}
      closeLabel={closeLabel}
      onClose={close}
      composerRef={composerRef}
    />
  );

  return (
    <>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement(chat)}
      </p>

      {dock.mode === 'docked' && (
        <aside className={styles.column} aria-label="Hublot, l'assistant">
          {panel('docked', 'Replier Hublot')}
        </aside>
      )}

      {dock.mode === 'floating' && (
        <div
          className={styles.floating}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          onKeyDown={onKeyDown}
        >
          {panel('floating', 'Fermer Hublot')}
        </div>
      )}

      {dock.mode === 'launcher' && (
        <button
          ref={launcherRef}
          type="button"
          className={styles.launcher}
          aria-label={chat.busy ? 'Ouvrir Hublot, qui répond' : "Ouvrir Hublot, l'assistant"}
          onClick={open}
        >
          <Orb
            state={chat.orbState}
            getLevel={chat.getLevel}
            tone="day"
            size={52}
            backdrop={false}
          />
        </button>
      )}
    </>
  );
}
