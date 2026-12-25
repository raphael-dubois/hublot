/**
 * Faire partir un message : le copier, ou l'ouvrir dans sa messagerie. Hublot
 * n'envoie rien lui-même. Après une relance, il propose de repousser la suivante.
 */
import { useEffect, useRef, useState } from 'react';
import { useUpdateApplication } from '../../../api/applications';
import type { MessageText } from '../../../api/messages';
import type { Application, MessageKind } from '../../../api/types';
import { Button, ButtonLink } from '../../../design/components/Button';
import { CheckIcon, CopyIcon, MailIcon } from '../../../design/components/icons';
import { addDaysValue, formatDate, todayValue } from '../../../lib/dates';
import { errorMessage } from '../../../lib/errors';
import { mailtoLink } from './messageRules';
import styles from './Messages.module.css';

/** Temps pendant lequel le bouton dit « Copié ». */
const COPIED_MS = 2500;

interface MessageActionsProps {
  application: Application;
  kind: MessageKind;
  text: MessageText;
}

export function MessageActions({ application, kind, text }: MessageActionsProps) {
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const mail = mailtoLink(text);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text.body);
    } catch {
      setNotice('Votre navigateur refuse la copie. Sélectionnez le texte, puis copiez-le.');
      return false;
    }
    setNotice(null);
    setSent(true);
    return true;
  };

  return (
    <>
      <div role="status" className={styles.notice}>
        {notice && <p>{notice}</p>}
        {sent && kind === 'follow_up' && <Postpone application={application} />}
      </div>
      <Button
        className={styles.send}
        icon={copied ? <CheckIcon /> : <CopyIcon />}
        onClick={() => void copy().then(setCopied)}
      >
        {copied ? 'Copié' : 'Copier'}
      </Button>
      <ButtonLink
        to={mail.href}
        className={styles.send}
        variant="secondary"
        icon={<MailIcon />}
        onClick={(event) => {
          if (mail.complete) {
            setSent(true);
            return;
          }
          // Trop long pour un lien : le texte passe par le presse-papiers, et la
          // messagerie s'ouvre une fois la copie faite.
          event.preventDefault();
          void copy().then((done) => {
            if (!done) return;
            setNotice("Message copié : collez-le dans l'e-mail.");
            window.location.assign(mail.href);
          });
        }}
      >
        {mail.complete ? 'Ouvrir dans ma messagerie' : 'Copier et ouvrir ma messagerie'}
      </ButtonLink>
    </>
  );
}

/** « Reporter d'une semaine », comme sur le tableau de bord. */
function Postpone({ application }: { application: Application }) {
  const update = useUpdateApplication();
  const done = useRef<HTMLParagraphElement>(null);
  const date = update.data?.follow_up_at;
  useEffect(() => {
    // Le bouton cliqué disparaît : le focus passe à ce qui le remplace.
    if (date) done.current?.focus();
  }, [date]);

  if (date)
    return (
      <p ref={done} tabIndex={-1}>
        Prochaine relance le {formatDate(date)}.
      </p>
    );
  return (
    <>
      <p>
        {update.isError
          ? errorMessage(update.error)
          : 'Relance envoyée ? La suivante peut attendre.'}
      </p>
      <Button
        variant="ghost"
        size="sm"
        loading={update.isPending}
        onClick={() =>
          update.mutate({
            id: application.id,
            patch: { follow_up_at: addDaysValue(todayValue(), 7) },
          })
        }
      >
        Reporter d'une semaine
      </Button>
    </>
  );
}
