/**
 * Blocs du tableau de bord. Au-dessus de l'horizon, ce qui vient (relances,
 * entretiens) ; en dessous, ce qui est acquis (candidatures, scores, mémoire).
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useUpdateApplication } from '../../api/applications';
import { useCreateNote } from '../../api/notes';
import type { Application, ApplicationStatus, MockInterview, RealInterview } from '../../api/types';
import { ScoreRing } from '../../components/ScoreRing';
import { StatusBar } from '../../components/StatusBar';
import { Button, ButtonLink } from '../../design/components/Button';
import { Field, TextArea } from '../../design/components/Field';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../design/components/toastContext';
import {
  addDaysValue,
  formatDate,
  formatRelativeDay,
  formatShortDay,
  todayValue,
} from '../../lib/dates';
import { mockKindInSentence, mockKindLabels, realInterviewKindInSentence } from '../../lib/labels';
import styles from './Dashboard.module.css';
import { trendSentence } from './personalization';

export function FollowUps({ items }: { items: Application[] }) {
  const update = useUpdateApplication();
  const toast = useToast();
  return (
    <section className={styles.block} aria-labelledby="follow-ups-title">
      <h3 id="follow-ups-title" className={styles.blockTitle}>
        Relances à faire
        {items.length > 0 && <span className={styles.count}>{items.length}</span>}
      </h3>
      {items.length === 0 ? (
        <p className={styles.quiet}>Aucune relance en attente : vous êtes à jour.</p>
      ) : (
        <ul className={styles.list}>
          {items.map((application) => (
            <li key={application.id} className={styles.row}>
              <div className={styles.rowText}>
                <Link to={`/app/applications/${application.id}`} className={styles.rowTitle}>
                  {application.company}
                </Link>
                <span className={styles.rowMeta}>
                  {application.job_title}
                  {application.follow_up_at && (
                    <>, relance prévue {formatRelativeDay(application.follow_up_at)}</>
                  )}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: application.id, patch: { follow_up_at: addDaysValue(todayValue(), 7) } },
                    {
                      onSuccess: () =>
                        toast.success(`Relance de ${application.company} reportée d'une semaine.`),
                      onError: (error) => toast.error(errorMessage(error)),
                    },
                  )
                }
              >
                Reporter d'une semaine
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function UpcomingInterviews({ items }: { items: RealInterview[] }) {
  return (
    <section className={styles.block} aria-labelledby="upcoming-title">
      <h3 id="upcoming-title" className={styles.blockTitle}>
        Prochains entretiens
      </h3>
      {items.length === 0 ? (
        <p className={styles.quiet}>
          Aucun entretien prévu. Déclarez-le dans <Link to="/app/interviews">Entretiens</Link> dès
          qu'il est fixé.
        </p>
      ) : (
        <ul className={styles.list}>
          {items.map((interview) => (
            <li key={interview.id} className={styles.row}>
              <span className={styles.date}>{formatShortDay(interview.date)}</span>
              <div className={styles.rowText}>
                <span className={styles.rowTitle}>{interview.company}</span>
                <span className={styles.rowMeta}>
                  {interview.round_number === 1 ? '1er tour' : `${interview.round_number}ᵉ tour`},{' '}
                  {realInterviewKindInSentence[interview.kind]}
                </span>
              </div>
              <ButtonLink
                variant="secondary"
                size="sm"
                to={
                  interview.application_id
                    ? `/app/interviews?application=${interview.application_id}`
                    : '/app/interviews'
                }
              >
                Me préparer
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Pipeline({ counts }: { counts: Record<ApplicationStatus, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section className={styles.block} aria-labelledby="pipeline-title">
      <h3 id="pipeline-title" className={styles.blockTitle}>
        Candidatures
      </h3>
      {total === 0 ? (
        <>
          <p className={styles.quiet}>
            Ajoutez votre première candidature pour suivre chaque étape.
          </p>
          <ButtonLink to="/app/applications?new=1" size="sm">
            Ajouter une candidature
          </ButtonLink>
        </>
      ) : (
        <>
          <p className={styles.figure}>
            <span className="tabular">{total}</span> candidature{total > 1 ? 's' : ''} suivie
            {total > 1 ? 's' : ''}
          </p>
          <StatusBar counts={counts} />
          <Link to="/app/applications" className={styles.more}>
            Ouvrir le tableau des candidatures
          </Link>
        </>
      )}
    </section>
  );
}

export function LastScore({
  interview,
  trend,
}: {
  interview: MockInterview | null;
  trend: number | null | undefined;
}) {
  const sentence = trendSentence(trend);
  return (
    <section className={styles.block} aria-labelledby="score-title">
      <h3 id="score-title" className={styles.blockTitle}>
        Dernier entraînement
      </h3>
      {!interview && (
        <>
          <p className={styles.quiet}>
            Aucun entraînement pour l'instant. Un entretien simulé prend une dizaine de minutes.
          </p>
          <ButtonLink to="/app/interviews" size="sm">
            Lancer une simulation
          </ButtonLink>
        </>
      )}
      {interview?.status === 'in_progress' && (
        <>
          <p className={styles.quiet}>
            Votre {mockKindInSentence[interview.kind]} avec {interview.interviewer.name} est en
            cours.
          </p>
          <ButtonLink to={`/app/interviews/${interview.id}`} size="sm">
            Reprendre l'entretien
          </ButtonLink>
        </>
      )}
      {interview?.status === 'abandoned' && (
        <>
          <p className={styles.quiet}>
            Votre dernier entretien a été arrêté avant la première réponse.
          </p>
          <ButtonLink to="/app/interviews" size="sm">
            Lancer une simulation
          </ButtonLink>
        </>
      )}
      {interview?.status === 'completed' && interview.overall_score !== null && (
        <>
          <div className={styles.score}>
            <ScoreRing score={interview.overall_score} size={88} />
            <div>
              <p className={styles.rowTitle}>{mockKindLabels[interview.kind]}</p>
              <p className={styles.rowMeta}>
                {interview.ended_at
                  ? formatDate(interview.ended_at)
                  : formatDate(interview.started_at)}
              </p>
            </div>
          </div>
          {sentence && <p className={styles.trend}>{sentence}</p>}
          <Link to={`/app/interviews/${interview.id}/results`} className={styles.more}>
            Revoir le bilan
          </Link>
        </>
      )}
    </section>
  );
}

export function MemorySummary({
  stories,
  notesThisWeek,
}: {
  stories: number;
  notesThisWeek: number;
}) {
  return (
    <section className={styles.block} aria-labelledby="memory-title">
      <h3 id="memory-title" className={styles.blockTitle}>
        Mémoire de carrière
      </h3>
      <p className={styles.figure}>
        <span className="tabular">{stories}</span> réalisation{stories > 1 ? 's' : ''} au format
        STAR
      </p>
      <p className={styles.rowMeta}>
        {notesThisWeek === 0
          ? 'Aucune note cette semaine.'
          : `${notesThisWeek} note${notesThisWeek > 1 ? 's' : ''} ajoutée${notesThisWeek > 1 ? 's' : ''} cette semaine.`}
      </p>
      <div className={styles.links}>
        <Link to="/app/memory" className={styles.more}>
          Ouvrir la mémoire
        </Link>
        <Link to="/app/journal" className={styles.more}>
          Ouvrir le journal
        </Link>
      </div>
    </section>
  );
}

export function QuickJournal() {
  const [content, setContent] = useState('');
  const create = useCreateNote();
  const toast = useToast();
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = () => {
    if (!content.trim()) {
      setError('Écrivez au moins une phrase.');
      return;
    }
    setError(undefined);
    create.mutate(
      {
        title: `Semaine du ${formatDate(todayValue())}`,
        content: content.trim(),
        kind: 'work_journal',
      },
      {
        onSuccess: () => {
          setContent('');
          toast.success('Note ajoutée au journal de bord.');
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };

  return (
    <section className={`${styles.block} ${styles.journal}`} aria-labelledby="journal-title">
      <h3 id="journal-title" className={styles.journalTitle}>
        Qu'avez-vous réussi cette semaine ?
      </h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className={styles.journalForm}
      >
        <Field
          label="Votre note"
          hideLabel
          hint="Un problème résolu, une décision, un retour positif : Hublot en tirera vos réalisations."
          error={error}
        >
          {(c) => (
            <TextArea
              {...c}
              rows={4}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder="J'ai automatisé le rapport mensuel ; il prend maintenant 5 minutes au lieu de 2 heures."
            />
          )}
        </Field>
        <Button type="submit" loading={create.isPending}>
          Noter dans mon journal
        </Button>
      </form>
    </section>
  );
}
