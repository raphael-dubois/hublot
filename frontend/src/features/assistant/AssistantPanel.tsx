/**
 * Le panneau de Hublot, le même dans la colonne de droite, la fenêtre
 * flottante ou le plein écran du téléphone : en-tête avec l'orbe, bande
 * « Hublot voit cette page », conversation ou historique, et zone d'écriture.
 *
 * Il ne lit aucune donnée lui-même (clé Gemini, prénom, historique viennent
 * d'`Assistant`) : le Studio le montre dans chaque état avec un faux échange.
 * Le mouvement suit `motion` (`APP_MOTION` par défaut) : orbe de 56 px dans
 * la conversation, accueil animé une fois par ouverture, mots en fondu avec
 * un trait au bout pendant le flux.
 */
import {
  Fragment,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAssistantConversations, useDeleteAssistantConversation } from '../../api/assistant';
import type { AssistantConversation } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { SETTINGS_AI } from '../../components/AiKeyStatus';
import { Orb } from '../../components/Orb';
import { Button, ButtonLink } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import {
  ArrowLeftIcon,
  CloseIcon,
  ListIcon,
  PlusIcon,
  TrashIcon,
} from '../../design/components/icons';
import { formatRelativeDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { frenchSpacing } from '../../lib/typography';
import { AnswerText } from './AnswerText';
import styles from './Assistant.module.css';
import { AssistantWelcome } from './AssistantWelcome';
import { LiveOrb } from './LiveOrb';
import { APP_MOTION, type AssistantMotion } from './motionOptions';
import { type AssistantPageContext, suggestionsFor } from './pageContext';
import type { AssistantChat } from './useAssistantChat';

/** Longueur maximale d'une question (comme le serveur). */
export const QUESTION_MAX = 4000;

export type PanelVariant = 'docked' | 'floating';

interface AssistantPanelProps {
  chat: AssistantChat;
  page: AssistantPageContext;
  variant: PanelVariant;
  titleId: string;
  closeLabel: string;
  onClose: () => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  /** Sans clé Gemini : « Ajouter ma clé Gemini » remplace la zone d'écriture. */
  needsKey: boolean;
  firstName: string;
  /** L'historique (il lit ses données) ; `onOpen` rouvre une conversation. */
  renderHistory: (onOpen: (id: string) => void) => ReactNode;
  /** L'accueil s'anime : le panneau vient d'être ouvert par la personne. */
  greet?: boolean;
  motion?: AssistantMotion;
}

function ToolButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.tool}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function AssistantPanel({
  chat,
  page,
  variant,
  titleId,
  closeLabel,
  onClose,
  composerRef,
  needsKey,
  firstName,
  renderHistory,
  greet = false,
  motion = APP_MOTION,
}: AssistantPanelProps) {
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const empty = chat.conversationId === null && chat.pending === null;
  // Pendant l'accueil, l'orbe de l'accueil est la cible de la Métamorphose.
  const welcoming = view === 'chat' && chat.messages.length === 0 && chat.pending === null;

  return (
    <section className={styles.panel} data-variant={variant} aria-labelledby={titleId}>
      <header className={styles.header}>
        <span
          className={styles.headerOrb}
          data-hidden={welcoming || undefined}
          {...(welcoming ? {} : { 'data-panel-orb': '' })}
        >
          <Orb
            state={chat.orbState}
            getLevel={chat.getLevel}
            tone="day"
            size={40}
            backdrop={false}
          />
        </span>
        <h2 id={titleId} className={styles.title} data-panel-content="">
          Hublot
        </h2>
        <div className={styles.tools} data-panel-content="">
          {view === 'chat' ? (
            <ToolButton label="Voir mes conversations" onClick={() => setView('history')}>
              <ListIcon />
            </ToolButton>
          ) : (
            <ToolButton label="Revenir à la conversation" onClick={() => setView('chat')}>
              <ArrowLeftIcon />
            </ToolButton>
          )}
          <ToolButton
            label="Commencer une nouvelle conversation"
            disabled={chat.busy || (empty && view === 'chat')}
            onClick={() => {
              chat.open(null);
              setView('chat');
              composerRef.current?.focus();
            }}
          >
            <PlusIcon />
          </ToolButton>
          <ToolButton label={closeLabel} onClick={onClose}>
            <CloseIcon />
          </ToolButton>
        </div>
      </header>

      <p className={styles.context} data-panel-content="">
        Hublot voit cette page : <strong>{page.label}</strong>. Vos notes privées restent hors de sa
        vue.
      </p>

      {view === 'history' ? (
        renderHistory((id) => {
          chat.open(id);
          setView('chat');
        })
      ) : (
        <>
          <Conversation
            chat={chat}
            page={page}
            needsKey={needsKey}
            firstName={firstName}
            greet={greet}
            motion={motion}
          />
          {needsKey ? (
            <div className={styles.keyNotice} data-panel-content="">
              <p>
                Pour que je vous réponde, ajoutez votre clé Gemini. Elle se crée gratuitement dans
                Google AI Studio.
              </p>
              <ButtonLink to={SETTINGS_AI} size="sm">
                Ajouter ma clé Gemini
              </ButtonLink>
            </div>
          ) : (
            <Composer chat={chat} composerRef={composerRef} titleId={titleId} />
          )}
        </>
      )}
    </section>
  );
}

function Conversation({
  chat,
  page,
  needsKey,
  firstName,
  greet,
  motion,
}: {
  chat: AssistantChat;
  page: AssistantPageContext;
  needsKey: boolean;
  firstName: string;
  greet: boolean;
  motion: AssistantMotion;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const { messages, pending } = chat;

  const empty = messages.length === 0 && pending === null;

  // L'accueil se lit depuis le début. Une conversation suit la réponse qui
  // s'écrit, sauf si la personne est remontée lire plus haut.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (empty) element.scrollTop = 0;
    else if (stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [empty, messages.length, pending?.answer, pending?.question, chat.phase]);

  // L'orbe de la conversation se tient au-dessus de la dernière réponse :
  // celle qui s'écrit, ou la dernière enregistrée.
  const lastAnswer = pending ? -1 : messages.findLastIndex((m) => m.role === 'assistant');
  const live = (
    <li className={styles.liveRow}>
      <LiveOrb state={chat.orbState} getLevel={chat.getLevel} label={motion.thinking} />
    </li>
  );

  return (
    <div
      ref={scroller}
      className={styles.scroller}
      data-panel-content=""
      onScroll={(event) => {
        const element = event.currentTarget;
        stickToBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 48;
      }}
    >
      {chat.loading ? (
        <p className={styles.muted}>Ouverture de la conversation…</p>
      ) : empty ? (
        <AssistantWelcome
          firstName={firstName}
          suggestions={needsKey ? [] : suggestionsFor(page.ref.kind)}
          onPick={(text) => void chat.send(text)}
          animate={greet}
          style={motion.welcome}
        />
      ) : (
        <ol className={styles.messages}>
          {messages.map((message, index) =>
            message.role === 'user' ? (
              <Question key={message.id} text={message.content} />
            ) : (
              <Fragment key={message.id}>
                {index === lastAnswer && live}
                <Answer text={message.content} />
              </Fragment>
            ),
          )}
          {pending && (
            <>
              <Question text={pending.question} />
              {live}
              {pending.answer && (
                <Answer
                  text={pending.answer}
                  streaming={chat.phase === 'speaking'}
                  stream={motion.stream}
                />
              )}
            </>
          )}
        </ol>
      )}
      {chat.phase === 'error' && (
        <div className={styles.error}>
          <AiErrorNotice error={chat.error} onRetry={chat.retry} />
          <Button variant="ghost" size="sm" onClick={chat.dismissError}>
            Retirer ma question
          </Button>
        </div>
      )}
    </div>
  );
}

function Question({ text }: { text: string }) {
  return (
    <li className={styles.question}>
      <span className="visually-hidden">Vous : </span>
      {text}
    </li>
  );
}

function Answer({
  text,
  streaming = false,
  stream,
}: {
  text: string;
  streaming?: boolean;
  stream?: AssistantMotion['stream'];
}) {
  return (
    <li className={styles.answer}>
      <span className="visually-hidden">Hublot : </span>
      <AnswerText text={text} streaming={streaming} stream={stream} />
    </li>
  );
}

function Composer({
  chat,
  composerRef,
  titleId,
}: {
  chat: AssistantChat;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  titleId: string;
}) {
  const [text, setText] = useState('');
  const canSend = text.trim() !== '' && !chat.busy;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    void chat.send(text);
    setText('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Entrée envoie ; Maj + Entrée passe à la ligne.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const remaining = QUESTION_MAX - text.length;

  return (
    <form className={styles.composer} onSubmit={submit} data-panel-content="">
      <label htmlFor={`${titleId}-question`} className="visually-hidden">
        Écrire à Hublot
      </label>
      <textarea
        ref={composerRef}
        id={`${titleId}-question`}
        className={styles.input}
        placeholder="Écrire à Hublot"
        rows={2}
        maxLength={QUESTION_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={remaining < 200 ? `${titleId}-remaining` : undefined}
      />
      <div className={styles.composerFoot}>
        {remaining < 200 ? (
          <span id={`${titleId}-remaining`} className={styles.muted}>
            {remaining} caractères restants
          </span>
        ) : (
          <span className={styles.hint}>Maj + Entrée pour aller à la ligne</span>
        )}
        <Button type="submit" size="sm" disabled={!canSend}>
          Envoyer
        </Button>
      </div>
    </form>
  );
}

/** L'historique des conversations, gardé sur le compte. */
export function History({ chat, onOpen }: { chat: AssistantChat; onOpen: (id: string) => void }) {
  const list = useAssistantConversations();
  const remove = useDeleteAssistantConversation();
  const [toDelete, setToDelete] = useState<AssistantConversation | null>(null);

  const items = list.data?.items ?? [];

  return (
    <div className={styles.scroller} data-panel-content="">
      <h3 className={styles.historyTitle}>Mes conversations</h3>
      {list.isPending ? (
        <p className={styles.muted}>Chargement…</p>
      ) : list.isError ? (
        <p className={styles.muted} role="alert">
          {errorMessage(list.error)}
        </p>
      ) : items.length === 0 ? (
        <p className={styles.muted}>Vos conversations avec Hublot apparaîtront ici.</p>
      ) : (
        <ul className={styles.history}>
          {items.map((conversation) => (
            <li key={conversation.id} className={styles.historyItem}>
              <button
                type="button"
                className={styles.historyOpen}
                aria-current={conversation.id === chat.conversationId ? 'true' : undefined}
                disabled={chat.busy}
                onClick={() => onOpen(conversation.id)}
              >
                <span className={styles.historyName}>{conversation.title}</span>
                <span className={styles.muted}>{formatRelativeDay(conversation.updated_at)}</span>
              </button>
              <ToolButton
                label={`Supprimer la conversation « ${conversation.title} »`}
                disabled={chat.busy}
                onClick={() => setToDelete(conversation)}
              >
                <TrashIcon />
              </ToolButton>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title="Supprimer cette conversation ?"
        confirmLabel="Supprimer la conversation"
        tone="danger"
        loading={remove.isPending}
        onCancel={() => {
          remove.reset();
          setToDelete(null);
        }}
        onConfirm={() => {
          if (!toDelete) return;
          const id = toDelete.id;
          remove.mutate(id, {
            onSuccess: () => {
              if (chat.conversationId === id) chat.open(null);
              setToDelete(null);
            },
          });
        }}
      >
        {toDelete && (
          <p>
            {frenchSpacing(
              `« ${toDelete.title} » disparaîtra de votre historique, avec ses messages. Cette suppression est définitive.`,
            )}
          </p>
        )}
        {remove.isError && (
          <p className={styles.muted} role="alert">
            {errorMessage(remove.error)}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
