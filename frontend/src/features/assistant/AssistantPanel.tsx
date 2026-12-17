/**
 * Le panneau de Hublot, le même dans la colonne de droite, la fenêtre
 * flottante ou le plein écran du téléphone : en-tête avec l'orbe, bande
 * « Hublot voit cette page », conversation ou historique, et zone d'écriture.
 */
import {
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAiSettings } from '../../api/ai';
import { useAssistantConversations, useDeleteAssistantConversation } from '../../api/assistant';
import { useMe } from '../../api/auth';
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
}: AssistantPanelProps) {
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const { data: ai } = useAiSettings();
  const needsKey = ai !== undefined && !ai.has_own_key && !ai.mock_mode;
  const empty = chat.conversationId === null && chat.pending === null;

  return (
    <section className={styles.panel} data-variant={variant} aria-labelledby={titleId}>
      <header className={styles.header}>
        <Orb
          className={styles.headerOrb}
          state={chat.orbState}
          getLevel={chat.getLevel}
          tone="day"
          size={40}
          backdrop={false}
        />
        <h2 id={titleId} className={styles.title}>
          Hublot
        </h2>
        <div className={styles.tools}>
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

      <p className={styles.context}>
        Hublot voit cette page : <strong>{page.label}</strong>. Vos notes privées restent hors de sa
        vue.
      </p>

      {view === 'history' ? (
        <History
          chat={chat}
          onOpen={(id) => {
            chat.open(id);
            setView('chat');
          }}
        />
      ) : (
        <>
          <Conversation chat={chat} page={page} needsKey={needsKey} />
          {needsKey ? (
            <div className={styles.keyNotice}>
              <p>
                Pour que je vous réponde, ajoutez votre clé Gemini. Elle se crée gratuitement dans
                Google AI Studio.
              </p>
              <ButtonLink to={SETTINGS_AI} size="sm">
                Ajouter ma clé Gemini
              </ButtonLink>
            </div>
          ) : (
            <Composer chat={chat} composerRef={composerRef} />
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
}: {
  chat: AssistantChat;
  page: AssistantPageContext;
  needsKey: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const { messages, pending } = chat;

  // Suit la réponse qui s'écrit, sauf si la personne est remontée lire plus haut.
  useEffect(() => {
    const element = scroller.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, pending?.answer, pending?.question, chat.phase]);

  const empty = messages.length === 0 && pending === null;

  return (
    <div
      ref={scroller}
      className={styles.scroller}
      onScroll={(event) => {
        const element = event.currentTarget;
        stickToBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 48;
      }}
    >
      {chat.loading ? (
        <p className={styles.muted}>Ouverture de la conversation…</p>
      ) : empty ? (
        <Welcome
          suggestions={needsKey ? [] : suggestionsFor(page.ref.kind)}
          onPick={(text) => void chat.send(text)}
        />
      ) : (
        <ol className={styles.messages}>
          {messages.map((message) =>
            message.role === 'user' ? (
              <Question key={message.id} text={message.content} />
            ) : (
              <Answer key={message.id} text={message.content} />
            ),
          )}
          {pending && (
            <>
              <Question text={pending.question} />
              {pending.answer ? (
                <Answer text={pending.answer} />
              ) : (
                chat.phase === 'thinking' && <li className={styles.thinking}>Hublot réfléchit…</li>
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

function Answer({ text }: { text: string }) {
  return (
    <li className={styles.answer}>
      <span className="visually-hidden">Hublot : </span>
      <AnswerText text={text} />
    </li>
  );
}

function Welcome({
  suggestions,
  onPick,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
}) {
  const { data: user } = useMe();
  const firstName = user?.display_name.trim().split(/\s+/)[0] ?? '';
  return (
    <div className={styles.welcome}>
      <p className={styles.greeting}>{firstName ? `Bonjour ${firstName}.` : 'Bonjour.'}</p>
      <p className={styles.voice}>
        {frenchSpacing(
          'Je lis la page ouverte et vos données dans Hublot pour vous aider à avancer : une relance, une candidature, un entretien à préparer.',
        )}
      </p>
      {suggestions.length > 0 && (
        <ul className={styles.suggestions} aria-label="Questions pour commencer">
          {suggestions.map((text) => (
            <li key={text}>
              <button type="button" className={styles.suggestion} onClick={() => onPick(text)}>
                {frenchSpacing(text)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Composer({
  chat,
  composerRef,
}: {
  chat: AssistantChat;
  composerRef: RefObject<HTMLTextAreaElement | null>;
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
    <form className={styles.composer} onSubmit={submit}>
      <label htmlFor="assistant-question" className="visually-hidden">
        Écrire à Hublot
      </label>
      <textarea
        ref={composerRef}
        id="assistant-question"
        className={styles.input}
        placeholder="Écrire à Hublot"
        rows={2}
        maxLength={QUESTION_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={remaining < 200 ? 'assistant-remaining' : undefined}
      />
      <div className={styles.composerFoot}>
        {remaining < 200 ? (
          <span id="assistant-remaining" className={styles.muted}>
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

function History({ chat, onOpen }: { chat: AssistantChat; onOpen: (id: string) => void }) {
  const list = useAssistantConversations();
  const remove = useDeleteAssistantConversation();
  const [toDelete, setToDelete] = useState<AssistantConversation | null>(null);

  const items = list.data?.items ?? [];

  return (
    <div className={styles.scroller}>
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
