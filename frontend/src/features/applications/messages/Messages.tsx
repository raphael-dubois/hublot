/**
 * Section « Messages » d'une candidature : la lettre, la relance et le
 * remerciement. Celui qui a du sens maintenant vient en tête, avec sa raison ;
 * les autres restent à un clic. Rien ne s'écrit sans que la personne le demande.
 * `?section=messages` mène droit ici, depuis les priorités du jour.
 */
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useRealInterviews } from '../../../api/interviews';
import { useLastWriting, useMessages, useWriteMessage } from '../../../api/messages';
import type {
  Application,
  ApplicationMessage,
  MessageKind,
  RealInterview,
} from '../../../api/types';
import { AiKeyStatus } from '../../../components/AiKeyStatus';
import { AtWork } from '../../../components/AtWork';
import { Button } from '../../../design/components/Button';
import { SparkIcon } from '../../../design/components/icons';
import { InfoTip } from '../../../design/components/InfoTip';
import { ErrorState, LoadingState } from '../../../design/components/States';
import { daysFromToday, formatDate, formatRelativeDay } from '../../../lib/dates';
import { MESSAGE_KINDS } from '../../../lib/enums';
import { errorMessage } from '../../../lib/errors';
import { messageKindLabels } from '../../../lib/labels';
import { frenchSpacing } from '../../../lib/typography';
import page from '../Applications.module.css';
import { MessageDrawer } from './MessageDrawer';
import { messageTexts, nextMessage } from './messageRules';
import styles from './Messages.module.css';

export function Messages({ application }: { application: Application }) {
  const messages = useMessages(application.id);
  const interviews = useRealInterviews(application.id, { forApplication: true });
  const [open, setOpen] = useState<MessageKind | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const requested = useSearchParams()[0].get('section') === 'messages';
  useEffect(() => {
    if (!requested) return;
    title.current?.scrollIntoView?.({ block: 'start' });
    title.current?.focus({ preventScroll: true });
  }, [requested]);
  const items = messages.data?.items ?? [];
  const meetings = interviews.data?.items ?? [];
  const next = nextMessage(application, meetings, items);
  const kinds = [...MESSAGE_KINDS].sort(
    (a, b) => Number(b === next?.kind) - Number(a === next?.kind),
  );

  return (
    <section className={page.section} aria-labelledby="messages-title">
      <div className={styles.head}>
        <h2
          id="messages-title"
          ref={title}
          tabIndex={-1}
          className={`${page.sectionTitle} ${styles.title}`}
        >
          Messages
        </h2>
        <InfoTip label="Les messages">
          Hublot AI écrit à partir de l'annonce, de votre profil et de vos réalisations, dans la
          langue de l'annonce. Vos notes privées ne partent jamais chez Google. Rien n'est envoyé à
          l'entreprise : c'est vous qui le faites.
        </InfoTip>
      </div>

      {(messages.isPending || interviews.isPending) && <LoadingState />}
      {messages.isError && (
        <ErrorState
          message={errorMessage(messages.error)}
          onRetry={() => void messages.refetch()}
        />
      )}
      {messages.isSuccess && !interviews.isPending && (
        <>
          <ul className={styles.register}>
            {kinds.map((kind) => (
              <MessageRow
                key={kind}
                kind={kind}
                application={application}
                written={items.filter((message) => message.kind === kind)}
                reason={next?.kind === kind ? next.reason : null}
                detail={waitingDetail(kind, application, meetings)}
                onOpen={() => setOpen(kind)}
              />
            ))}
          </ul>
          <AiKeyStatus />
          <MessageDrawer
            kind={open}
            application={application}
            messages={items}
            onClose={() => setOpen(null)}
          />
        </>
      )}
    </section>
  );
}

/** Quand ce message servira, tant qu'il n'est pas écrit. */
function waitingDetail(
  kind: MessageKind,
  { follow_up_at }: Application,
  interviews: RealInterview[],
): string {
  if (kind === 'cover_letter') return 'Pour accompagner votre candidature.';
  if (kind === 'follow_up')
    return follow_up_at && daysFromToday(follow_up_at) > 0
      ? `Prévue ${formatRelativeDay(follow_up_at)}.`
      : 'Quand la réponse tarde.';
  const coming = interviews.findLast(({ date }) => daysFromToday(date) > 0);
  return coming ? `Après votre entretien du ${formatDate(coming.date)}.` : 'Après un entretien.';
}

interface MessageRowProps {
  kind: MessageKind;
  application: Application;
  /** Messages déjà écrits, du plus récent au plus ancien. */
  written: ApplicationMessage[];
  /** Pourquoi ce message a du sens maintenant ; `null` pour les autres. */
  reason: string | null;
  detail: string;
  onOpen: () => void;
}

function MessageRow({ kind, application, written, reason, detail, onOpen }: MessageRowProps) {
  const write = useWriteMessage(application.id);
  const last = useLastWriting(application.id, kind);
  const writing = last?.status === 'pending';
  const texts = messageTexts[kind];
  const latest = written[0];
  // Une relance prévue depuis la dernière en demande une nouvelle.
  const toWrite = !writing && (reason !== null || !latest);

  // Le panneau a pu être fermé avant la fin : la ligne dit aussi l'échec.
  const failed = toWrite && last?.status === 'error';

  let state = detail;
  if (failed) state = "Hublot AI n'a pas pu l'écrire. Réessayez.";
  else if (latest) {
    const day = formatDate(latest.created_at);
    state =
      written.length === 1
        ? `Version du ${day}.`
        : `${written.length} versions, la dernière du ${day}.`;
  }

  return (
    <li className={styles.row} data-now={reason !== null || undefined}>
      <div className={styles.about}>
        {reason === null ? (
          <p className={styles.kind}>{messageKindLabels[kind]}</p>
        ) : (
          <p className={styles.reason}>{frenchSpacing(reason)}</p>
        )}
        {writing ? (
          <AtWork>{texts.writing}</AtWork>
        ) : (
          (reason === null || failed) && <p className={page.quiet}>{state}</p>
        )}
      </div>
      <Button
        size="sm"
        variant={reason === null ? 'ghost' : 'primary'}
        icon={toWrite && <SparkIcon />}
        onClick={() => {
          if (toWrite) write.mutate({ kind });
          onOpen();
        }}
      >
        {toWrite ? texts.write : texts.open}
      </Button>
    </li>
  );
}
