/**
 * Tableau de bord personnalisé (`/app`). Les priorités du jour d'abord, puis ce
 * que les agents ont laissé, puis il s'adapte à la situation : en poste, le journal de bord et les raccourcis vers
 * l'entretien annuel et la négociation de salaire.
 */
import { Link } from 'react-router';
import { useMe } from '../../api/auth';
import { useDashboard, usePriorities, useProgress } from '../../api/dashboard';
import { useProfile } from '../../api/profile';
import { ButtonLink } from '../../design/components/Button';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { firstNameOf } from '../../lib/dates';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { SearchProposals } from '../agents/SearchProposals';
import { WhileAway } from '../agents/WhileAway';
import styles from './Dashboard.module.css';
import { ComingNext, LastScore, MemorySummary, Pipeline, QuickJournal } from './DashboardBlocks';
import { capSentence, greeting } from './personalization';
import { Priorities } from './Priorities';

export function DashboardPage() {
  useDocumentTitle('Tableau de bord');
  const { data: user } = useMe();
  const dashboard = useDashboard();
  const priorities = usePriorities();
  const profile = useProfile();
  // La progression est un plus : si elle échoue, le tableau de bord reste affiché.
  const progress = useProgress();

  const employed = profile.data?.situation === 'employed';
  const cap = capSentence(profile.data);
  const name = user ? firstNameOf(user.display_name) : '';
  const actions = priorities.data?.items ?? [];
  // Un profil vide est déjà une priorité : l'inviter deux fois serait de trop.
  const inviteToSetCap =
    profile.isSuccess && !priorities.isPending && !actions.some(({ kind }) => kind === 'profile');

  return (
    <div className={styles.page}>
      <header className={styles.greeting}>
        <h1 className={styles.hello}>
          {greeting()} {name}.
        </h1>
        {cap ? (
          <p className={styles.cap}>{cap}</p>
        ) : (
          inviteToSetCap && (
            <p className={styles.cap}>
              <Link to="/app/settings">Définissez votre cap</Link> pour des entraînements sur
              mesure.
            </p>
          )
        )}
      </header>

      {dashboard.isError ? (
        <ErrorState
          message={errorMessage(dashboard.error)}
          onRetry={() => void dashboard.refetch()}
        />
      ) : dashboard.isPending || priorities.isPending ? (
        <LoadingState label="Chargement du tableau de bord…" />
      ) : (
        <>
          <div className={styles.ahead}>
            <Priorities priorities={priorities} />
            {employed && (
              <section aria-labelledby="week-title">
                <h2 id="week-title" className={styles.sectionTitle}>
                  Cette semaine
                </h2>
                <div className={styles.employedAhead}>
                  <QuickJournal />
                  <div className={styles.shortcuts}>
                    <p className={styles.shortcutsTitle}>Préparer un rendez-vous important</p>
                    <ButtonLink to="/app/interviews?kind=annual_review" variant="secondary">
                      Préparer mon entretien annuel
                    </ButtonLink>
                    <ButtonLink to="/app/interviews?kind=salary_negotiation" variant="secondary">
                      Négocier mon salaire
                    </ButtonLink>
                  </div>
                </div>
              </section>
            )}
          </div>
          <SearchProposals />
          <WhileAway />
          <ComingNext dashboard={dashboard.data} priorities={actions} />

          <hr className={styles.horizon} />

          <section aria-labelledby="track-title">
            <h2 id="track-title" className={styles.sectionTitle}>
              Où vous en êtes
            </h2>
            <div className={styles.grid3}>
              {employed ? (
                <>
                  <MemorySummary
                    stories={dashboard.data.stories_count}
                    notesThisWeek={dashboard.data.notes_this_week}
                  />
                  <LastScore
                    interview={dashboard.data.last_mock_interview}
                    trend={progress.data?.trend}
                  />
                  <Pipeline counts={dashboard.data.applications_by_status} />
                </>
              ) : (
                <>
                  <Pipeline counts={dashboard.data.applications_by_status} />
                  <LastScore
                    interview={dashboard.data.last_mock_interview}
                    trend={progress.data?.trend}
                  />
                  <MemorySummary
                    stories={dashboard.data.stories_count}
                    notesThisWeek={dashboard.data.notes_this_week}
                  />
                </>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
