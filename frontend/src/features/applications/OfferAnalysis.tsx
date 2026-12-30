/**
 * Analyse IA d'une offre par rapport au profil : score de compatibilité,
 * compétences demandées, forces, manques, questions probables et conseils.
 *
 * Hublot la lance le plus souvent tout seul (`features/ai/AutoReading.tsx`) :
 * l'écran suit alors la lecture, puis se met à jour sans toucher au focus.
 */
import { useRef } from 'react';
import { useAnalyzeApplication, useLastAnalysis } from '../../api/applications';
import type { Application } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { AiKeyStatus } from '../../components/AiKeyStatus';
import { AtWork } from '../../components/AtWork';
import { ScoreRing } from '../../components/ScoreRing';
import { Button } from '../../design/components/Button';
import { SparkIcon } from '../../design/components/icons';
import { formatDate } from '../../lib/dates';
import { frenchSpacing } from '../../lib/typography';
import { useAutoReading } from '../ai/autoReadingContext';
import styles from './Applications.module.css';
import { OfferSkills } from './OfferSkills';

export function OfferAnalysis({ application }: { application: Application }) {
  const analyze = useAnalyzeApplication();
  // La dernière analyse, qu'elle vienne du bouton ou de Hublot.
  const last = useLastAnalysis(application.id);
  const { waiting } = useAutoReading();
  const titleRef = useRef<HTMLHeadingElement>(null);

  const analysis = application.match_analysis;
  const reading = last?.status === 'pending';
  const queued = !reading && waiting.some(({ id }) => id === application.id);
  const busy = reading || queued;
  const run = () => {
    analyze.mutate(application.id);
    // Le bouton cliqué laisse la place à « Hublot AI lit… » : le focus reste là.
    titleRef.current?.focus({ preventScroll: true });
  };
  const progress = (
    <AtWork>
      {reading ? 'Hublot AI lit cette annonce…' : 'Hublot AI lira cette annonce dans un instant.'}
    </AtWork>
  );

  return (
    <section
      className={styles.analysis}
      aria-labelledby="analysis-title"
      aria-busy={reading || undefined}
    >
      <div className={styles.sectionHead}>
        <h2 id="analysis-title" ref={titleRef} tabIndex={-1} className={styles.sectionTitle}>
          Analyse de l'offre
        </h2>
        {analysis && busy && progress}
        {analysis && !busy && (
          <Button variant="ghost" size="sm" icon={<SparkIcon />} onClick={run}>
            Relancer l'analyse
          </Button>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {analyze.isPending && 'Hublot AI lit cette annonce.'}
        {last?.status === 'success' &&
          analysis &&
          `Analyse terminée : compatibilité ${analysis.score} sur 100.`}
      </p>

      {!busy && last?.status === 'error' && <AiErrorNotice error={last.error} onRetry={run} />}

      {!analysis && (
        <div className={styles.analysisEmpty}>
          <p>Votre compatibilité, vos forces, vos manques et les questions probables.</p>
          {!application.offer_text && (
            <p className={styles.quiet}>
              Ajoutez le texte de l'annonce pour une analyse plus précise.
            </p>
          )}
          <div className={styles.analysisActions}>
            {busy ? (
              progress
            ) : (
              <Button icon={<SparkIcon />} onClick={run}>
                Analyser l'offre
              </Button>
            )}
            <AiKeyStatus />
          </div>
        </div>
      )}

      {analysis && (
        <div className={styles.analysisResult}>
          <div className={styles.analysisScore}>
            <ScoreRing
              score={analysis.score}
              size={104}
              label={`Compatibilité : ${analysis.score} sur 100`}
            />
            <div>
              <p className={styles.analysisSummary}>{frenchSpacing(analysis.summary)}</p>
              <p className={styles.quiet}>
                {application.analysis_todo && !busy
                  ? "L'annonce attend une nouvelle analyse : celle-ci n'est plus à jour."
                  : `Analysée le ${formatDate(analysis.analyzed_at)}`}
              </p>
            </div>
          </div>
          <OfferSkills skills={analysis.skills} />
          <div className={styles.analysisGrid}>
            <AnalysisList title="Vos forces" items={analysis.strengths} tone="strength" />
            <AnalysisList title="Vos manques" items={analysis.gaps} tone="gap" />
            <AnalysisList title="Questions probables" items={analysis.likely_questions} />
            <AnalysisList title="Conseils" items={analysis.advice} />
          </div>
        </div>
      )}
    </section>
  );
}

function AnalysisList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone?: 'strength' | 'gap';
}) {
  return (
    <div className={styles.analysisList} data-tone={tone}>
      <h3 className={styles.analysisListTitle}>{title}</h3>
      {items.length === 0 ? (
        <p className={styles.quiet}>Rien à signaler.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item}>{frenchSpacing(item)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
