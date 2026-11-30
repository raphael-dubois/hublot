/**
 * Tableau de bord personnalisé (`/app`). Il s'adapte à la situation :
 * en recherche ou en études, les candidatures et les relances d'abord ;
 * en poste, le journal de bord en tête, la mémoire de carrière et les
 * raccourcis vers l'entretien annuel et la négociation de salaire.
 */
import { Link } from 'react-router';
import { useMe } from '../../api/auth';
import { useDashboard, useProgress } from '../../api/dashboard';
import { useProfile } from '../../api/profile';
import { ButtonLink } from '../../design/components/Button';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { firstNameOf } from '../../lib/dates';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './Dashboard.module.css';
import {
  FollowUps,
  LastScore,
  MemorySummary,
  Pipeline,
  QuickJournal,
  UpcomingInterviews,
} from './DashboardBlocks';
import { capSentence, greeting } from './personalization';

export function DashboardPage() {
  useDocumentTitle('Tableau de bord');
  const { data: user } = useMe();
  const dashboard = useDashboard();
  const profile = useProfile();
  // La progression est un plus : si elle échoue, le tableau de bord reste affiché.
  const progress = useProgress();

  const employed = profile.data?.situation === 'employed';
  const cap = capSentence(profile.data);
  const name = user ? firstNameOf(user.display_name) : '';

  return (
    <div className={styles.page}>
      <header className={styles.greeting}>
        <h1 className={styles.hello}>
          {greeting()} {name}.
        </h1>
        {cap ? (
          <p className={styles.cap}>{cap}</p>
        ) : (
          profile.isSuccess && (
            <p className={styles.cap}>
              <Link to="/app/settings">Définissez votre cap</Link> pour des entraînements sur
              mesure.
            </p>
          )
        )}
      </header>

      {dashboard.isPending && <LoadingState label="Chargement du tableau de bord…" />}
      {dashboard.isError && (
        <ErrorState
          message={errorMessage(dashboard.error)}
          onRetry={() => void dashboard.refetch()}
        />
      )}
      {dashboard.isSuccess && (
        <>
          <section className={styles.ahead} aria-labelledby="ahead-title">
            <h2 id="ahead-title" className={styles.sectionTitle}>
              {employed ? 'Cette semaine' : 'À venir'}
            </h2>
            {employed ? (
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
            ) : (
              <div className={styles.grid2}>
                <FollowUps items={dashboard.data.follow_ups_due} />
                <UpcomingInterviews items={dashboard.data.upcoming_real_interviews} />
              </div>
            )}
          </section>

          <hr className={styles.horizon} />

          <section aria-labelledby="track-title">
            <h2 id="track-title" className={styles.sectionTitle}>
              Votre parcours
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
