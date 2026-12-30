/**
 * Hublot à l'écran, sans les données : la colonne de droite (grand écran),
 * la bulle repliée qui ouvre une fenêtre, ou le plein écran du téléphone
 * (`compact`). `Assistant` le branche sur l'API ; le Studio, sur un faux
 * échange.
 *
 * Mouvement (`motion.transition`, Métamorphose dans l'application) : la
 * fenêtre et la colonne naissent de la bulle et y rentrent. La surface est
 * opaque dès la première image (une découpe ronde qui grandit, pas un
 * fondu) ; la fermeture attend la fin de l'animation avant de retirer le
 * panneau. Une ouverture n'est animée que si la personne l'a demandée.
 *
 * Le focus va dans la zone d'écriture à l'ouverture, revient sur la bulle à la
 * fermeture ; Échap ferme la fenêtre. Une région `role="status"` annonce ce
 * que fait Hublot, réponse complète comprise.
 */
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  canAnimate,
  panelTargets,
  playPanelTransition,
} from '../../motion/assistant/panelTransitions';
import { usePrefersReducedMotion } from '../../motion/usePrefersReducedMotion';
import styles from './Assistant.module.css';
import { AssistantLauncher } from './AssistantLauncher';
import { AssistantPanel } from './AssistantPanel';
import { APP_MOTION, type AssistantMotion } from './motionOptions';
import type { AssistantPageContext } from './pageContext';
import type { AssistantMode } from './useAssistantDock';
import type { AssistantChat } from './useAssistantChat';

/** Annonce en texte de ce que fait la bulle (elle-même décorative). */
function announcement(chat: AssistantChat): string {
  switch (chat.phase) {
    case 'thinking':
      return 'Hublot AI réfléchit.';
    case 'speaking':
      return 'Hublot AI répond.';
    case 'done': {
      const last = chat.messages[chat.messages.length - 1];
      return last?.role === 'assistant'
        ? `Hublot AI a répondu : ${last.content}`
        : 'Hublot AI a répondu.';
    }
    default:
      return '';
  }
}

export interface AssistantViewProps {
  mode: AssistantMode;
  /** Téléphone : la fenêtre prend tout l'écran. */
  compact: boolean;
  chat: AssistantChat;
  page: AssistantPageContext;
  needsKey: boolean;
  firstName: string;
  renderHistory: (onOpen: (id: string) => void) => ReactNode;
  onOpen: () => void;
  onClose: () => void;
  motion?: AssistantMotion;
  /** Studio : identifiant du titre, unique par aperçu. */
  titleId: string;
}

export function AssistantView({
  mode,
  compact,
  chat,
  page,
  needsKey,
  firstName,
  renderHistory,
  onOpen,
  onClose,
  motion = APP_MOTION,
  titleId,
}: AssistantViewProps) {
  const reducedMotion = usePrefersReducedMotion();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLElement>(null);
  const spotRef = useRef<HTMLSpanElement>(null);
  const closing = useRef(false);
  // Ce qui suit un changement de disposition demandé par la personne.
  const after = useRef<'open' | 'close' | null>(null);
  // L'accueil s'anime une fois par ouverture demandée (pas au chargement).
  const [greet, setGreet] = useState(false);
  const settings = useRef({ transition: motion.transition, reducedMotion });
  useEffect(() => {
    settings.current = { transition: motion.transition, reducedMotion };
  }, [motion.transition, reducedMotion]);

  // Réponse arrivée fenêtre fermée : la bulle repliée la signale jusqu'à l'ouverture.
  const [ready, setReady] = useState(false);
  const [seenPhase, setSeenPhase] = useState(chat.phase);
  if (chat.phase !== seenPhase) {
    setSeenPhase(chat.phase);
    if (chat.phase === 'done' && mode === 'launcher') setReady(true);
  }

  useLayoutEffect(() => {
    const next = after.current;
    after.current = null;
    if (next === 'close') {
      launcherRef.current?.focus();
      return;
    }
    const surface = surfaceRef.current;
    if (next !== 'open' || !surface) return;
    composerRef.current?.focus();
    const { transition, reducedMotion: still } = settings.current;
    void playPanelTransition(transition, 'open', panelTargets(surface, spotRef.current), still);
  }, [mode]);

  const open = () => {
    after.current = 'open';
    setReady(false);
    setGreet(true);
    onOpen();
  };

  const close = () => {
    const surface = surfaceRef.current;
    if (closing.current) return;
    const finish = () => {
      closing.current = false;
      after.current = 'close';
      onClose();
    };
    const { transition, reducedMotion: still } = settings.current;
    // Sans animation possible, la fermeture est immédiate.
    if (!surface || !canAnimate(surface, still)) {
      finish();
      return;
    }
    closing.current = true;
    void playPanelTransition(
      transition,
      'close',
      panelTargets(surface, spotRef.current),
      still,
    ).then(finish);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && mode === 'floating') {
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
      needsKey={needsKey}
      firstName={firstName}
      renderHistory={renderHistory}
      greet={greet}
      motion={motion}
    />
  );

  // Le contour du « Tracé » et la ligne de l'« Horizon », dans la surface.
  const guides = (
    <>
      <svg className={styles.outline} aria-hidden="true" focusable="false">
        <path data-panel-outline="" pathLength={1} />
      </svg>
      <span className={styles.horizon} data-panel-horizon="" aria-hidden="true" />
    </>
  );

  return (
    <>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement(chat)}
      </p>

      {mode === 'docked' && (
        <aside ref={surfaceRef} className={styles.column} aria-label="Hublot AI, l'assistant">
          {guides}
          {panel('docked', 'Replier Hublot AI')}
        </aside>
      )}

      {mode === 'floating' && (
        <div
          ref={(element) => {
            surfaceRef.current = element;
          }}
          className={styles.floating}
          data-compact={compact || undefined}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          onKeyDown={onKeyDown}
        >
          {guides}
          {panel('floating', 'Fermer Hublot AI')}
        </div>
      )}

      {/* La place de la bulle repliée : point de départ et d'arrivée des transitions. */}
      <span ref={spotRef} className={styles.launcherSpot}>
        {mode === 'launcher' && (
          <AssistantLauncher
            ref={launcherRef}
            state={chat.orbState}
            getLevel={chat.getLevel}
            busy={chat.busy}
            ready={ready}
            onClick={open}
            hover={motion.hover}
            readySignal={motion.ready}
          />
        )}
      </span>
    </>
  );
}
