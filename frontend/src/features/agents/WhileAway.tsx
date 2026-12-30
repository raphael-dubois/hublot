/**
 * « Pendant votre absence », sur Aujourd'hui : les mots que la personne n'a pas encore
 * lus, tous agents confondus, sur une seule feuille. Sans mot, elle n'existe pas.
 */
import { useId, useRef, useState } from 'react';
import { useAgents, useAgentWords, useSeeWords } from '../../api/agents';
import { useHideOffer } from '../../api/jobSearch';
import type { AgentWord } from '../../api/types';
import { Button, ButtonLink } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { listFr, quoteFr } from '../../lib/typography';
import { SingleOfferDrawer } from '../offers/OfferReading';
import { offerButtonId } from '../offers/offerText';
import { AgentSign } from './AgentSign';
import { momentText, visitSummary } from './visits';
import styles from './Words.module.css';
import { authorsOf, authorsText, type Subject, subjectsOf } from './words';

/** Au-delà, la feuille prendrait la place des priorités. */
const SHOWN = 3;

export function WhileAway() {
  const words = useAgentWords();
  // Lue ici, une offre garde sa ligne : son mot ne disparaît pas sous les yeux.
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Subject | null>(null);
  const { mutate: see } = useSeeWords();
  const restore = useHideOffer();
  const toast = useToast();
  const waiting = (words.data?.items ?? []).filter(
    ({ id, seen_at }) => seen_at === null || reading.has(id),
  );
  const subjects = subjectsOf(waiting);

  const read = (subject: Subject) => {
    const ids = subject.words.map(({ id }) => id);
    setReading(new Set([...reading, ...ids]));
    setOpen(subject);
    see(ids);
  };
  const dismiss = (subject: Subject) => {
    const ids = subject.words.map(({ id }) => id);
    setReading(new Set([...reading].filter((id) => !ids.includes(id))));
    see(ids);
    if (subjects.length > 1) return;
    toast.success('Tout est vu.');
    document.getElementById('contenu')?.focus({ preventScroll: true });
  };

  return (
    <>
      {subjects.length > 0 && (
        <Sheet
          words={waiting}
          subjects={subjects}
          hidden={hidden}
          onRead={read}
          onDismiss={dismiss}
          onRestore={({ id }) =>
            restore.mutate(
              { id, hidden: false },
              {
                onSuccess: () => setHidden(new Set([...hidden].filter((other) => other !== id))),
                onError: (error) => toast.error(errorMessage(error)),
              },
            )
          }
        />
      )}
      <SingleOfferDrawer
        offer={open && { id: open.id, title: open.jobTitle }}
        words={open?.words ?? []}
        onClose={() => setOpen(null)}
        onHidden={() => {
          if (!open) return;
          setHidden(new Set([...hidden, open.id]));
          setOpen(null);
          window.setTimeout(() => document.getElementById(offerButtonId(open.id))?.focus());
        }}
      />
    </>
  );
}

interface SheetProps {
  words: AgentWord[];
  subjects: Subject[];
  /** Offres que la personne vient d'écarter : elle peut encore se raviser. */
  hidden: ReadonlySet<string>;
  onRead: (subject: Subject) => void;
  onDismiss: (subject: Subject) => void;
  onRestore: (subject: Subject) => void;
}

function Sheet({ words, subjects, hidden, onRead, onDismiss, onRestore }: SheetProps) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [all, setAll] = useState(false);
  const authors = authorsOf(words);
  const shown = all ? subjects : subjects.slice(0, SHOWN);
  const rest = subjects.length - shown.length;
  const unread = words.some(({ seen_at }) => seen_at === null);

  return (
    <section
      aria-labelledby={titleId}
      className={`${styles.sheet} ${styles.away}`}
      data-lit={unread || undefined}
    >
      <div className={styles.awayHead}>
        <AgentSign size={44} lit={unread} />
        <div>
          <div className={styles.awayTitle}>
            <h2 ref={title} id={titleId} tabIndex={-1}>
              Pendant votre absence
            </h2>
            <InfoTip label="Les mots de vos agents">
              Vos agents les écrivent eux-mêmes, avec leur propre IA. Une fois vus, ils s'en vont
              d'ici. Vous réglez ce que chacun peut faire dans Paramètres, Agents.
            </InfoTip>
          </div>
          <Passed words={words} authors={authors} />
        </div>
      </div>

      <ul className={styles.subjects}>
        {shown.map((subject) =>
          hidden.has(subject.id) ? (
            <li key={subject.id} className={`${styles.subject} ${styles.hidden}`}>
              Offre écartée.
              <Button
                id={offerButtonId(subject.id)}
                variant="ghost"
                size="sm"
                onClick={() => onRestore(subject)}
              >
                Annuler
                <span className="visually-hidden"> et garder {subject.jobTitle}</span>
              </Button>
            </li>
          ) : (
            <li key={subject.id} className={styles.subject}>
              <div className={styles.about}>
                <h3>
                  {subject.jobTitle}{' '}
                  <span className={styles.where}>
                    {subject.company}
                    {!subject.isOffer && ', dans vos candidatures'}
                  </span>
                </h3>
                {subject.words.map((word) => (
                  <div key={word.id}>
                    <p className={styles.text}>{quoteFr(word.text)}</p>
                    {authors.length > 1 && (
                      <p className={styles.signature}>
                        {word.agent_name}, {momentText(word.created_at)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <div className={styles.gestures}>
                {subject.isOffer ? (
                  <Button variant="secondary" size="sm" onClick={() => onRead(subject)}>
                    Lire l'offre <span className="visually-hidden">: {subject.jobTitle}</span>
                  </Button>
                ) : (
                  <ButtonLink variant="secondary" size="sm" to={`/app/applications/${subject.id}`}>
                    Ouvrir la candidature{' '}
                    <span className="visually-hidden">: {subject.jobTitle}</span>
                  </ButtonLink>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    // Le bouton s'en va avec sa ligne : le focus revient en haut de la feuille.
                    title.current?.focus({ preventScroll: true });
                    onDismiss(subject);
                  }}
                >
                  C'est vu <span className="visually-hidden">: {subject.jobTitle}</span>
                </Button>
              </div>
            </li>
          ),
        )}
      </ul>
      {rest > 0 && (
        <Button variant="ghost" size="sm" className={styles.more} onClick={() => setAll(true)}>
          {rest === 1 ? 'Afficher le dernier' : `Afficher les ${rest} autres`}
        </Button>
      )}
    </section>
  );
}

/** « Claude est passé aujourd'hui à 7 h 02. », et ce qu'il a fait ce jour-là. */
function Passed({ words, authors }: { words: AgentWord[]; authors: string[] }) {
  const agents = useAgents();
  const [last] = words;
  if (!last) return null;
  if (authors.length > 1) return <p className={styles.passed}>{listFr(authors)} sont passés.</p>;
  const visit = agents.data?.items
    .find(({ id }) => id === last.agent_id)
    // La plus récente d'abord : la première qui a commencé avant le mot est la bonne.
    ?.visits.find(({ started_at }) => started_at <= last.created_at);
  return (
    <>
      <p className={styles.passed}>
        {authorsText(words)} est passé {momentText(last.created_at)}.
      </p>
      {visit && <p className={styles.signature}>{visitSummary(visit)}.</p>}
    </>
  );
}
