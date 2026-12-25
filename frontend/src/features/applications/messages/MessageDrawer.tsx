/**
 * Un message ouvert : Hublot l'écrit, la personne le relit et le corrige
 * directement sur la lettre, demande une autre version, puis le copie ou l'ouvre
 * dans sa messagerie.
 */
import { useId, useRef, useState } from 'react';
import {
  type MessageText,
  useDeleteMessage,
  useLastWriting,
  useWriteMessage,
} from '../../../api/messages';
import type { Application, ApplicationMessage, MessageKind } from '../../../api/types';
import { AiErrorNotice } from '../../../components/AiErrorNotice';
import { AtWork } from '../../../components/AtWork';
import { Button } from '../../../design/components/Button';
import { ConfirmDialog } from '../../../design/components/ConfirmDialog';
import { Drawer } from '../../../design/components/Drawer';
import { Field, Select, TextInput } from '../../../design/components/Field';
import { SparkIcon, TrashIcon } from '../../../design/components/icons';
import { useToast } from '../../../design/components/toastContext';
import { formatDate } from '../../../lib/dates';
import { errorMessage } from '../../../lib/errors';
import { messageKindLabels } from '../../../lib/labels';
import { MessageActions } from './MessageActions';
import { messageTexts } from './messageRules';
import styles from './Messages.module.css';
import { useCorrections } from './useCorrections';

/** Mêmes limites que l'API. */
const SUBJECT_MAX = 200;
const BODY_MAX = 5000;
const INSTRUCTIONS_MAX = 500;

/** La feuille, déjà là pendant que Hublot écrit. */
const BLANK: MessageText = { subject: '', body: '' };

interface MessageDrawerProps {
  /** Type de message à montrer ; `null`, le panneau est fermé. */
  kind: MessageKind | null;
  application: Application;
  /** Messages de la candidature, du plus récent au plus ancien. */
  messages: ApplicationMessage[];
  onClose: () => void;
}

export function MessageDrawer({ kind, application, messages, onClose }: MessageDrawerProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const versions = messages.filter((message) => message.kind === kind);
  const latest = versions[0];
  const message = versions.find(({ id }) => id === selectedId) ?? latest;

  const write = useWriteMessage(application.id);
  const last = useLastWriting(application.id, kind);
  const writing = last?.status === 'pending';
  const rewriting = writing && last.request.instructions !== undefined;
  // Un message écrit de zéro prend la place : l'ancien prêterait à confusion.
  const shown = writing && !rewriting ? undefined : message;

  const { text, state, change, save, leave } = useCorrections(application.id, message);
  const root = useRef<HTMLDivElement>(null);
  /** Remonte en haut de la lettre, là où Hublot dit ce qu'il fait. */
  const goToTop = () => {
    root.current?.focus();
    root.current?.scrollIntoView?.({ block: 'start' });
  };

  const close = () => {
    void leave();
    setSelectedId(null);
    onClose();
  };
  const rewrite = async (instructions: string) => {
    // Hublot repart du texte enregistré : les corrections d'abord.
    if (!kind || !(await save())) return;
    write.mutate({ kind, instructions });
    goToTop();
  };

  return (
    <Drawer
      open={kind !== null}
      onClose={close}
      title={kind && messageKindLabels[kind]}
      description={`${application.company}, ${application.job_title}`}
      footer={
        shown && (
          <MessageActions key={shown.id} application={application} kind={shown.kind} text={text} />
        )
      }
    >
      {kind && (
        <div ref={root} tabIndex={-1} className={styles.letter}>
          <div className={styles.top}>
            <div role="status">
              {writing ? (
                <AtWork>{messageTexts[kind].writing}</AtWork>
              ) : (
                shown && <p>Relisez les faits avant d'envoyer.</p>
              )}
            </div>
            {shown && !writing && versions.length > 1 && (
              <Field label="Version" hideLabel>
                {(c) => (
                  <Select
                    {...c}
                    value={shown.id}
                    onChange={(event) => {
                      void save();
                      setSelectedId(event.target.value);
                    }}
                  >
                    {versions.map(({ id, created_at }, index) => (
                      <option key={id} value={id}>
                        Version {versions.length - index}, {formatDate(created_at)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>

          {last?.status === 'error' && (
            <AiErrorNotice error={last.error} onRetry={() => write.mutate(last.request)} />
          )}

          {writing && !shown && <LetterSheet text={BLANK} readOnly />}
          {shown && (
            <>
              <LetterSheet
                text={text}
                readOnly={writing}
                onChange={change}
                onBlur={() => void save()}
              />
              <SaveState
                state={state}
                empty={text.body.trim() === ''}
                onRetry={() => void save()}
              />
              {shown === latest && (
                <RewriteForm key={shown.id} writing={writing} onRewrite={rewrite} />
              )}
              <DeleteMessage
                applicationId={application.id}
                id={shown.id}
                onDeleted={() => {
                  setSelectedId(null);
                  if (versions.length === 1) onClose();
                  else goToTop();
                }}
              />
            </>
          )}
        </div>
      )}
    </Drawer>
  );
}

interface LetterSheetProps {
  text: MessageText;
  readOnly: boolean;
  onChange?: (patch: Partial<MessageText>) => void;
  onBlur?: () => void;
}

/** La lettre : on écrit dessus, comme sur une feuille. */
function LetterSheet({ text, readOnly, onChange, onBlur }: LetterSheetProps) {
  const id = useId();
  return (
    <div className={styles.sheet} inert={text === BLANK} onBlur={onBlur}>
      <div className={styles.subject}>
        <label htmlFor={id}>Objet</label>
        <input
          id={id}
          value={text.subject}
          maxLength={SUBJECT_MAX}
          readOnly={readOnly}
          placeholder={readOnly ? undefined : 'Sans objet'}
          onChange={(event) => onChange?.({ subject: event.target.value })}
        />
      </div>
      {/* Le même texte, invisible, donne sa hauteur au champ : rien ne défile dedans. */}
      <div className={styles.body} data-text={text.body}>
        <textarea
          aria-label="Message"
          value={text.body}
          maxLength={BODY_MAX}
          readOnly={readOnly}
          onChange={(event) => onChange?.({ body: event.target.value })}
        />
      </div>
    </div>
  );
}

function SaveState({
  state,
  empty,
  onRetry,
}: {
  state: 'saved' | 'saving' | 'failed';
  empty: boolean;
  onRetry: () => void;
}) {
  if (empty) return <p className={styles.state}>Un message vide n'est pas enregistré.</p>;
  if (state === 'failed')
    return (
      <p className={styles.state} data-failed role="alert">
        Vos corrections ne sont pas enregistrées.{' '}
        <button type="button" className={styles.retry} onClick={onRetry}>
          Réessayer
        </button>
      </p>
    );
  return <p className={styles.state}>{state === 'saving' ? 'Enregistrement…' : 'Enregistré'}</p>;
}

function RewriteForm({
  writing,
  onRewrite,
}: {
  writing: boolean;
  onRewrite: (instructions: string) => void;
}) {
  const [instructions, setInstructions] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRewrite(instructions);
      }}
    >
      <Field label="Une autre version" hint="Hublot repart de ce texte, qui reste disponible.">
        {(c) => (
          <div className={styles.rewrite}>
            <TextInput
              {...c}
              value={instructions}
              maxLength={INSTRUCTIONS_MAX}
              disabled={writing}
              placeholder="Plus court, parler de mon stage…"
              onChange={(event) => setInstructions(event.target.value)}
            />
            <Button type="submit" variant="secondary" icon={<SparkIcon />} disabled={writing}>
              Réécrire
            </Button>
          </div>
        )}
      </Field>
    </form>
  );
}

function DeleteMessage({
  applicationId,
  id,
  onDeleted,
}: {
  applicationId: string;
  id: string;
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const remove = useDeleteMessage(applicationId);
  const toast = useToast();
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={<TrashIcon />}
        className={styles.flush}
        onClick={() => setConfirming(true)}
      >
        Supprimer ce message
      </Button>
      <ConfirmDialog
        open={confirming}
        title="Supprimer ce message ?"
        confirmLabel="Supprimer le message"
        loading={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(id, {
            onSuccess: () => {
              setConfirming(false);
              toast.success('Message supprimé.');
              onDeleted();
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      >
        Vos corrections partent avec lui.
      </ConfirmDialog>
    </>
  );
}
