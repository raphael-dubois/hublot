/**
 * Étape « Récapitulatif » : tout relire avant l'enregistrement, avec un retour
 * possible vers chaque étape.
 */
import { useFormContext } from 'react-hook-form';
import { useAiSettings } from '../../../api/ai';
import { Button } from '../../../design/components/Button';
import { formatMonth } from '../../../lib/dates';
import {
  contractTypeLabels,
  experienceLevelLabels,
  languageLabels,
  situationLabels,
} from '../../../lib/labels';
import { JobSearchInvitation } from '../../offers/JobSearchInvitation';
import type { OnboardingValues, StepId } from '../schema';
import styles from '../Onboarding.module.css';

interface SummaryStepProps {
  onEdit: (step: StepId) => void;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value || <span className={styles.muted}>Non renseigné</span>}</dd>
    </div>
  );
}

/** Relie par des virgules ce qui est renseigné. */
function joined(...parts: string[]): string {
  return parts.filter(Boolean).join(', ');
}

/** « 2021 à 2024 », « depuis 2024 » pour des études en cours, ou la seule année connue. */
function studyYears({ start_year: start, year: end }: OnboardingValues['education'][number]) {
  if (start && !end) return `depuis ${start}`;
  return start && start !== end ? `${start} à ${end}` : end;
}

export function SummaryStep({ onEdit }: SummaryStepProps) {
  const { getValues } = useFormContext<OnboardingValues>();
  const v = getValues();
  const { data: ai } = useAiSettings();
  const aiLabel = !ai
    ? ''
    : ai.provider === 'local'
      ? 'IA locale'
      : ai.has_own_key
        ? `Enregistrée (…${ai.key_last4 ?? ''})`
        : 'Pas encore ajoutée';

  return (
    <div className={styles.stack}>
      <section className={styles.summarySection} aria-labelledby="summary-you">
        <div className={styles.summaryHeader}>
          <h2 id="summary-you" className={styles.groupTitle}>
            Vous
          </h2>
          <Button variant="ghost" size="sm" onClick={() => onEdit('welcome')}>
            Modifier
          </Button>
        </div>
        <dl>
          <Row label="Nom" value={v.display_name} />
          <Row label="Situation" value={situationLabels[v.situation]} />
        </dl>
      </section>

      <section className={styles.summarySection} aria-labelledby="summary-cap">
        <div className={styles.summaryHeader}>
          <h2 id="summary-cap" className={styles.groupTitle}>
            Cap
          </h2>
          <Button variant="ghost" size="sm" onClick={() => onEdit('cap')}>
            Modifier
          </Button>
        </div>
        <dl>
          {v.situation === 'employed' && (
            <Row
              label="Poste actuel"
              value={joined(
                v.current_job.title,
                v.current_job.company,
                v.current_job.since && `depuis ${formatMonth(v.current_job.since)}`,
              )}
            />
          )}
          <Row
            label="Contrats"
            value={v.contract_types.map((c) => contractTypeLabels[c]).join(', ')}
          />
          <Row label="Poste visé" value={v.target_role} />
          <Row
            label="Niveau"
            value={v.experience_level ? experienceLevelLabels[v.experience_level] : ''}
          />
          <Row label="Localisation" value={v.location} />
          <Row label="Langue des entretiens" value={languageLabels[v.interview_language]} />
        </dl>
      </section>

      <section className={styles.summarySection} aria-labelledby="summary-background">
        <div className={styles.summaryHeader}>
          <h2 id="summary-background" className={styles.groupTitle}>
            Parcours
          </h2>
          <Button variant="ghost" size="sm" onClick={() => onEdit('background')}>
            Modifier
          </Button>
        </div>
        <dl>
          <Row
            label="Expériences"
            value={v.experiences
              .map((e) => (e.company ? `${e.title} chez ${e.company}` : e.title))
              .join(' ; ')}
          />
          <Row
            label="Formations"
            value={v.education.map((e) => joined(e.degree, e.school, studyYears(e))).join(' ; ')}
          />
          <Row label="Compétences" value={v.skills.join(', ')} />
        </dl>
      </section>

      <section className={styles.summarySection} aria-labelledby="summary-ai">
        <div className={styles.summaryHeader}>
          <h2 id="summary-ai" className={styles.groupTitle}>
            Votre IA
          </h2>
          <Button variant="ghost" size="sm" onClick={() => onEdit('ai')}>
            Modifier
          </Button>
        </div>
        <dl>
          <Row label="Clé Gemini" value={aiLabel} />
        </dl>
      </section>

      <JobSearchInvitation />
    </div>
  );
}
