/**
 * Centre d'entraînement (`/app/interviews`) : lancer une simulation, suivre
 * sa progression (courbe et moyennes par critère), revoir l'historique et
 * déclarer ses entretiens réels. `?kind=`, `?application=`, `?skill=` (un nom
 * de compétence) ou `?new=1` ouvrent directement la préparation, depuis le
 * tableau de bord, une candidature ou le suivi des compétences.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useProgress } from '../../api/dashboard';
import { useDeleteMockInterview, useMockInterviews, useRealInterviews } from '../../api/interviews';
import type { MockInterview, RealInterview } from '../../api/types';
import { Button, ButtonLink } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { PlusIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { formatDate } from '../../lib/dates';
import { isOneOf, MOCK_KINDS } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import {
  mockDifficultyLabels,
  mockKindLabels,
  mockStatusLabels,
  realInterviewKindInSentence,
  realInterviewOutcomeLabels,
} from '../../lib/labels';
import { listFr } from '../../lib/typography';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { trendSentence } from '../dashboard/personalization';
import styles from './Interviews.module.css';
import { PrepDrawer } from './PrepDrawer';
import { CriteriaBars, ProgressChart } from './ProgressChart';
import { RealInterviewDrawer } from './RealInterviewDrawer';
import { FEELING_LABELS } from './realInterviewForm';

export function InterviewsPage() {
  useDocumentTitle('Entretiens');
  const [params, setParams] = useSearchParams();
  const kindParam = params.get('kind');
  const applicationParam = params.get('application');
  const skillParam = params.get('skill')?.trim();
  const prepOpen =
    params.get('new') === '1' ||
    kindParam !== null ||
    applicationParam !== null ||
    Boolean(skillParam);
  const mocks = useMockInterviews();
  const progress = useProgress();
  const real = useRealInterviews();
  const remove = useDeleteMockInterview();
  const toast = useToast();
  const [toDelete, setToDelete] = useState<MockInterview | null>(null);
  const [realDrawer, setRealDrawer] = useState<{ interview: RealInterview | null } | null>(null);

  const openPrep = () => setParams({ new: '1' }, { replace: true });
  const closePrep = () => setParams({}, { replace: true });
  const sentence = trendSentence(progress.data?.trend);

  return (
    <>
      <PageHeader
        title="Entretiens"
        description="Entraînez-vous à l'oral avec un recruteur IA, et gardez la trace de vos vrais entretiens."
        actions={
          <Button icon={<PlusIcon />} onClick={openPrep}>
            Préparer une simulation
          </Button>
        }
      />

      <section className={styles.section} aria-labelledby="progress-title" id="progression">
        <h2 id="progress-title" className={styles.sectionTitle}>
          Votre progression
        </h2>
        {progress.isPending && <LoadingState />}
        {progress.isError && (
          <ErrorState
            message={errorMessage(progress.error)}
            onRetry={() => void progress.refetch()}
          />
        )}
        {progress.isSuccess && progress.data.interviews.length === 0 && (
          <p className={styles.quiet}>
            Terminez un premier entretien simulé pour voir votre courbe de progression.
          </p>
        )}
        {progress.isSuccess && progress.data.interviews.length > 0 && (
          <div className={styles.progressGrid}>
            <div>
              <ProgressChart points={progress.data.interviews} />
              {sentence && <p className={styles.trend}>{sentence}</p>}
            </div>
            <div>
              <h3 className={styles.subTitle}>Moyenne par critère</h3>
              <CriteriaBars
                items={progress.data.criteria_averages.map((c) => ({
                  key: c.key,
                  label: c.label,
                  value: c.average,
                }))}
              />
            </div>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="history-title">
        <h2 id="history-title" className={styles.sectionTitle}>
          Simulations
        </h2>
        {mocks.isPending && <LoadingState />}
        {mocks.isError && (
          <ErrorState message={errorMessage(mocks.error)} onRetry={() => void mocks.refetch()} />
        )}
        {mocks.isSuccess && mocks.data.items.length === 0 && (
          <EmptyState
            title="Votre premier entretien simulé vous attend."
            hour="noon"
            action={
              <Button icon={<PlusIcon />} onClick={openPrep}>
                Préparer une simulation
              </Button>
            }
          >
            Dix minutes, quelques questions à voix haute, et un bilan critère par critère.
          </EmptyState>
        )}
        {mocks.isSuccess && mocks.data.items.length > 0 && (
          <ul className={styles.rows}>
            {mocks.data.items.map((mock) => (
              <li key={mock.id} className={styles.row}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>{mockKindLabels[mock.kind]}</span>
                  <span className={styles.rowMeta}>
                    {formatDate(mock.started_at)}, avec {mock.interviewer.name}, difficulté{' '}
                    {mockDifficultyLabels[mock.difficulty].toLowerCase()}
                    {mock.focus_skills.length > 0 && `, sur ${listFr(mock.focus_skills)}`}
                  </span>
                </div>
                <span className={styles.rowScore}>
                  {mock.status === 'completed' && mock.overall_score !== null ? (
                    <span className="tabular">{mock.overall_score}</span>
                  ) : (
                    <span className={styles.status}>{mockStatusLabels[mock.status]}</span>
                  )}
                </span>
                <div className={styles.rowActions}>
                  {mock.status === 'in_progress' && (
                    <ButtonLink to={`/app/interviews/${mock.id}`} size="sm">
                      Reprendre
                    </ButtonLink>
                  )}
                  {mock.status === 'completed' && (
                    <ButtonLink
                      to={`/app/interviews/${mock.id}/results`}
                      size="sm"
                      variant="secondary"
                    >
                      Voir le bilan
                    </ButtonLink>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setToDelete(mock)}>
                    Supprimer
                    <span className="visually-hidden">
                      {' '}
                      la simulation du {formatDate(mock.started_at)}
                    </span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.section} aria-labelledby="real-title">
        <div className={styles.sectionHead}>
          <h2 id="real-title" className={styles.sectionTitle}>
            Entretiens réels
          </h2>
          <Button
            variant="secondary"
            size="sm"
            icon={<PlusIcon />}
            onClick={() => setRealDrawer({ interview: null })}
          >
            Déclarer un entretien
          </Button>
        </div>
        {real.isPending && <LoadingState />}
        {real.isError && (
          <ErrorState message={errorMessage(real.error)} onRetry={() => void real.refetch()} />
        )}
        {real.isSuccess && real.data.items.length === 0 && (
          <p className={styles.quiet}>
            Déclarez vos vrais entretiens : questions posées, ressenti, issue. Vos simulations
            viseront le tour suivant.
          </p>
        )}
        {real.isSuccess && real.data.items.length > 0 && (
          <RealInterviewList
            items={real.data.items}
            onEdit={(interview) => setRealDrawer({ interview })}
          />
        )}
      </section>

      <PrepDrawer
        open={prepOpen}
        onClose={closePrep}
        defaults={{
          // L'entretien mixte convient à une compétence, technique ou non.
          kind: isOneOf(MOCK_KINDS, kindParam) ? kindParam : skillParam ? 'mixed' : undefined,
          applicationId: applicationParam ?? undefined,
          skill: skillParam || undefined,
        }}
      />
      <RealInterviewDrawer
        open={realDrawer !== null}
        interview={realDrawer?.interview ?? null}
        onClose={() => setRealDrawer(null)}
      />
      <ConfirmDialog
        open={toDelete !== null}
        title="Supprimer cette simulation ?"
        confirmLabel="Supprimer la simulation"
        loading={remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() =>
          toDelete &&
          remove.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success('Simulation supprimée.');
              setToDelete(null);
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      >
        Son bilan disparaîtra aussi de votre progression.
      </ConfirmDialog>
    </>
  );
}

export function RealInterviewList({
  items,
  onEdit,
}: {
  items: RealInterview[];
  onEdit: (interview: RealInterview) => void;
}) {
  return (
    <ul className={styles.rows}>
      {items.map((interview) => (
        <li key={interview.id} className={styles.row}>
          <span className={styles.rowDate}>{formatDate(interview.date)}</span>
          <div className={styles.rowMain}>
            <span className={styles.rowTitle}>
              {interview.application_id ? (
                <Link to={`/app/applications/${interview.application_id}`}>
                  {interview.company}
                </Link>
              ) : (
                interview.company
              )}
            </span>
            <span className={styles.rowMeta}>
              {interview.round_number === 1 ? '1er tour' : `${interview.round_number}ᵉ tour`},{' '}
              {realInterviewKindInSentence[interview.kind]}
              {interview.feeling
                ? `, ressenti : ${FEELING_LABELS[String(interview.feeling)]?.toLowerCase() ?? ''}`
                : ''}
            </span>
          </div>
          <span className={styles.outcome} data-outcome={interview.outcome}>
            {realInterviewOutcomeLabels[interview.outcome]}
          </span>
          <div className={styles.rowActions}>
            <Button variant="ghost" size="sm" onClick={() => onEdit(interview)}>
              Modifier
              <span className="visually-hidden"> l'entretien du {formatDate(interview.date)}</span>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
