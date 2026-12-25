/**
 * Résultats d'un entretien simulé (`/app/interviews/:id/results`) : score
 * global animé et verdict, note des compétences travaillées, critères commentés,
 * forces, axes d'amélioration, prochaines étapes, et le détail question par
 * question avec la réponse suggérée. Actions : refaire, enregistrer le bilan au
 * journal, progression.
 */
import { type ReactNode, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { isApiError } from '../../api/client';
import { useMockInterview, useStartMockInterview } from '../../api/interviews';
import { useCreateNote } from '../../api/notes';
import type { Evaluation, MockInterviewDetail } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { ScoreRing } from '../../components/ScoreRing';
import { Button, ButtonLink } from '../../design/components/Button';
import { ArrowLeftIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { formatDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { mockDifficultyLabels, mockKindInSentence } from '../../lib/labels';
import { frenchSpacing } from '../../lib/typography';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { platform } from '../../platform';
import styles from './Interviews.module.css';
import { CriteriaBars } from './ProgressChart';
import { SkillScores } from './SkillScores';

export function ResultsPage() {
  const { id } = useParams();
  const detail = useMockInterview(id);
  useDocumentTitle("Bilan d'entretien");
  const back = (
    <Link to="/app/interviews" className={styles.back}>
      <ArrowLeftIcon size={16} />
      Entretiens
    </Link>
  );

  if (detail.isPending) return <LoadingState label="Chargement du bilan…" />;
  if (detail.isError) {
    return (
      <>
        <div className={styles.backRow}>{back}</div>
        {isApiError(detail.error, 'NOT_FOUND') ? (
          <EmptyState title="Ce bilan est introuvable." hour="dusk">
            Retrouvez vos autres entraînements dans <Link to="/app/interviews">Entretiens</Link>.
          </EmptyState>
        ) : (
          <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        )}
      </>
    );
  }

  const interview = detail.data;
  if (interview.status === 'in_progress')
    return <Navigate to={`/app/interviews/${interview.id}`} replace />;
  if (!interview.evaluation) {
    return (
      <>
        <div className={styles.backRow}>{back}</div>
        <EmptyState title="Cet entretien n'a pas été noté." hour="dusk">
          Il a été arrêté avant la première réponse.
        </EmptyState>
      </>
    );
  }
  return <Results interview={interview} evaluation={interview.evaluation} back={back} />;
}

function Results({
  interview,
  evaluation,
  back,
}: {
  interview: MockInterviewDetail;
  evaluation: Evaluation;
  back: ReactNode;
}) {
  const navigate = useNavigate();
  const restart = useStartMockInterview();
  const createNote = useCreateNote();
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const transcripts = new Map(interview.turns.map((t) => [t.index, t.answer_transcript]));

  const redo = () =>
    restart.mutate(
      {
        kind: interview.kind,
        difficulty: interview.difficulty,
        question_count: interview.question_count,
        application_id: interview.application_id,
        language: interview.language,
        focus_skills: interview.focus_skills,
      },
      {
        onSuccess: ({ interview: next, turn }) =>
          void navigate(`/app/interviews/${next.id}`, {
            state: { firstTurn: turn, mode: platform.supportsVoiceCapture ? 'voice' : 'text' },
          }),
      },
    );

  const saveToJournal = () =>
    createNote.mutate(
      {
        title: `Bilan : ${mockKindInSentence[interview.kind]} du ${formatDate(interview.ended_at ?? interview.started_at)}`,
        content: summaryText(interview, evaluation),
        kind: 'interview_prep',
        application_id: interview.application_id,
        tags: ['bilan', 'simulation'],
      },
      {
        onSuccess: () => {
          setSaved(true);
          toast.success('Bilan enregistré dans votre journal de bord.');
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  return (
    <>
      <PageHeader
        back={back}
        title={`Bilan : ${mockKindInSentence[interview.kind]}`}
        description={`Avec ${interview.interviewer.name}, le ${formatDate(interview.ended_at ?? interview.started_at)}. ${interview.question_count} questions, difficulté ${mockDifficultyLabels[interview.difficulty].toLowerCase()}.`}
      />

      <section className={styles.verdictBlock} aria-labelledby="verdict-title">
        <ScoreRing
          score={evaluation.overall_score}
          size={168}
          animate
          label={`Score global : ${evaluation.overall_score} sur 100`}
        />
        <div>
          <h2 id="verdict-title" className={styles.verdict}>
            {frenchSpacing(evaluation.verdict)}
          </h2>
          <p className={styles.quiet}>Score global, moyenne des critères ci-dessous.</p>
        </div>
      </section>

      {interview.focus_skills.length > 0 && (
        <SkillScores names={interview.focus_skills} scores={evaluation.skills} />
      )}

      <section className={styles.section} aria-labelledby="criteria-title">
        <h2 id="criteria-title" className={styles.sectionTitle}>
          Critère par critère
        </h2>
        <CriteriaBars
          items={evaluation.criteria.map((c) => ({
            key: c.key,
            label: c.label,
            value: c.score,
            comment: frenchSpacing(c.comment),
          }))}
        />
      </section>

      <div className={styles.lists}>
        <ResultList title="Vos forces" items={evaluation.strengths} tone="strength" />
        <ResultList title="Axes d'amélioration" items={evaluation.improvements} tone="gap" />
        <ResultList title="Prochaines étapes" items={evaluation.next_steps} />
      </div>

      <section className={styles.section} aria-labelledby="questions-title">
        <h2 id="questions-title" className={styles.sectionTitle}>
          Question par question
        </h2>
        <div className={styles.accordion}>
          {evaluation.per_question.map((q) => (
            <details key={q.index} className={styles.question}>
              <summary className={styles.questionSummary}>
                <span className={styles.questionText}>
                  <span className={styles.questionNumber}>Question {q.index + 1}</span>
                  {frenchSpacing(q.question)}
                </span>
                <span
                  className={`${styles.questionScore} tabular`}
                  aria-label={`Note : ${q.score} sur 100`}
                >
                  {q.score}
                </span>
              </summary>
              <dl className={styles.questionBody}>
                <div>
                  <dt>Votre réponse</dt>
                  <dd>{transcripts.get(q.index) ?? q.answer_summary}</dd>
                </div>
                <div>
                  <dt>Retour</dt>
                  <dd>{frenchSpacing(q.feedback)}</dd>
                </div>
                <div className={styles.better}>
                  <dt>Réponse suggérée</dt>
                  <dd>{frenchSpacing(q.better_answer)}</dd>
                </div>
              </dl>
            </details>
          ))}
        </div>
      </section>

      {restart.isError && <AiErrorNotice error={restart.error} onRetry={redo} />}
      <div className={styles.resultActions}>
        <Button loading={restart.isPending} onClick={redo}>
          Refaire un entretien
        </Button>
        <Button
          variant="secondary"
          loading={createNote.isPending}
          disabled={saved}
          onClick={saveToJournal}
        >
          {saved ? 'Bilan enregistré dans le journal' : 'Enregistrer ce bilan dans mon journal'}
        </Button>
        <ButtonLink to="/app/interviews#progression" variant="ghost">
          Voir ma progression
        </ButtonLink>
      </div>
    </>
  );
}

function ResultList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone?: 'strength' | 'gap';
}) {
  return (
    <section className={styles.resultList} data-tone={tone} aria-label={title}>
      <h3 className={styles.subTitle}>{title}</h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{frenchSpacing(item)}</li>
        ))}
      </ul>
    </section>
  );
}

/** Résumé structuré du bilan, enregistré comme note `interview_prep`. */
function summaryText(interview: MockInterviewDetail, evaluation: Evaluation): string {
  const lines = [
    `Score global : ${evaluation.overall_score}/100 (${evaluation.verdict}).`,
    `Entretien avec ${interview.interviewer.name}, ${interview.question_count} questions, difficulté ${mockDifficultyLabels[interview.difficulty].toLowerCase()}.`,
    ...(evaluation.skills.length > 0 ? ['', 'Compétences travaillées :'] : []),
    ...evaluation.skills.map((s) => `- ${s.name} : ${s.score}/100. ${s.comment}`),
    '',
    'Critères :',
    ...evaluation.criteria.map((c) => `- ${c.label} : ${c.score}/100. ${c.comment}`),
    '',
    'Forces :',
    ...evaluation.strengths.map((s) => `- ${s}`),
    '',
    "Axes d'amélioration :",
    ...evaluation.improvements.map((s) => `- ${s}`),
    '',
    'Prochaines étapes :',
    ...evaluation.next_steps.map((s) => `- ${s}`),
  ];
  return lines.join('\n');
}
