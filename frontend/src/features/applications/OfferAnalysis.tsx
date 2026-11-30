/**
 * Analyse IA d'une offre par rapport au profil (`POST /api/applications/{id}/analyze`) :
 * score de compatibilité, forces, manques, questions probables et conseils.
 */
import { useAnalyzeApplication } from '../../api/applications';
import type { Application } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { QuotaIndicator } from '../../components/QuotaIndicator';
import { ScoreRing } from '../../components/ScoreRing';
import { Button } from '../../design/components/Button';
import { SparkIcon } from '../../design/components/icons';
import { formatDate } from '../../lib/dates';
import { frenchSpacing } from '../../lib/typography';
import styles from './Applications.module.css';

export function OfferAnalysis({ application }: { application: Application }) {
  const analyze = useAnalyzeApplication();
  // Le résultat de la mutation s'affiche aussitôt, sans attendre que la page relise la candidature.
  const analysis = analyze.data?.match_analysis ?? application.match_analysis;
  const run = () => analyze.mutate(application.id);

  return (
    <section
      className={styles.analysis}
      aria-labelledby="analysis-title"
      aria-busy={analyze.isPending || undefined}
    >
      <div className={styles.sectionHead}>
        <h2 id="analysis-title" className={styles.sectionTitle}>
          Analyse de l'offre
        </h2>
        {analysis && (
          <Button
            variant="ghost"
            size="sm"
            icon={<SparkIcon />}
            loading={analyze.isPending}
            onClick={run}
          >
            Relancer l'analyse
          </Button>
        )}
      </div>

      {analyze.isError && <AiErrorNotice error={analyze.error} onRetry={run} />}

      {!analysis && (
        <div className={styles.analysisEmpty}>
          <p>
            L'IA compare l'offre à votre profil : score de compatibilité, forces, manques, questions
            probables et conseils pour l'entretien.
          </p>
          {!application.offer_text && (
            <p className={styles.quiet}>
              Ajoutez le texte de l'annonce pour une analyse plus précise.
            </p>
          )}
          <div className={styles.analysisActions}>
            <Button icon={<SparkIcon />} loading={analyze.isPending} onClick={run}>
              {analyze.isPending ? 'Analyse en cours…' : "Analyser l'offre"}
            </Button>
            <QuotaIndicator />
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
              <p className={styles.quiet}>Analysée le {formatDate(analysis.analyzed_at)}</p>
            </div>
          </div>
          <div className={styles.analysisGrid}>
            <AnalysisList title="Vos forces" items={analysis.strengths} tone="strength" />
            <AnalysisList title="Vos manques" items={analysis.gaps} tone="gap" />
            <AnalysisList title="Questions probables" items={analysis.likely_questions} />
            <AnalysisList title="Conseils" items={analysis.advice} />
          </div>
          <QuotaIndicator />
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
