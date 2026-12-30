/**
 * Plan d'apprentissage d'une compétence : le demander, cocher ses étapes, le
 * refaire. L'écriture continue si la personne change de page ; elle retrouve
 * alors « Hublot AI écrit votre plan… », puis le plan.
 *
 * `full` (dans la fiche) montre le détail de chaque étape ; sinon, seulement
 * celui de l'étape en cours.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useAiSettings } from '../../api/ai';
import { useLastPlan, useUpdateSkill, useWritePlan } from '../../api/skills';
import type { Skill } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { AiKeyStatus } from '../../components/AiKeyStatus';
import { AtWork } from '../../components/AtWork';
import { Button } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { InfoTip } from '../../design/components/InfoTip';
import { SparkIcon } from '../../design/components/icons';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { frenchSpacing } from '../../lib/typography';
import styles from './LearningPlan.module.css';
import type { SetSkillStatus } from './useSkillStatus';

interface LearningPlanProps {
  skill: Skill;
  onStatus: SetSkillStatus;
  full?: boolean;
}

export function LearningPlan({ skill, onStatus, full = false }: LearningPlanProps) {
  const { data: settings } = useAiSettings();
  const last = useLastPlan(skill.key);
  const writing = last?.status === 'pending';
  const write = useWritePlan();
  const [replacing, setReplacing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const ask = () => {
    asked.current = true;
    write.mutate(skill.key);
  };

  // Le bouton cliqué laisse la place à « Hublot AI écrit… » : le focus reste ici.
  useEffect(() => {
    if (!writing || !asked.current) return;
    asked.current = false;
    root.current?.focus({ preventScroll: true });
  }, [writing]);

  const canAsk = settings !== undefined && (settings.has_own_key || settings.mock_mode);
  const complete = skill.plan?.steps.every((step) => step.done) ?? false;

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="group"
      aria-label={`Plan pour ${skill.name}`}
      className={styles.plan}
    >
      <p className="visually-hidden" role="status">
        {writing && 'Hublot AI écrit votre plan.'}
        {last?.status === 'success' && skill.plan && 'Votre plan est prêt.'}
      </p>
      {last?.status === 'error' && <AiErrorNotice error={last.error} onRetry={ask} />}
      {writing && <AtWork>Hublot AI écrit votre plan…</AtWork>}

      {!writing && skill.plan && <Steps skill={skill} full={full} />}
      {!writing && complete && skill.status !== 'acquired' && (
        <div className={styles.actions}>
          <p className={styles.complete}>Toutes les étapes sont faites.</p>
          <Button onClick={() => void onStatus(skill, 'acquired')}>Marquer acquise</Button>
        </div>
      )}
      {!writing && skill.plan && full && canAsk && (
        <div className={styles.actions}>
          <Button
            variant="ghost"
            size="sm"
            icon={<SparkIcon />}
            className={styles.flush}
            onClick={() => setReplacing(true)}
          >
            Refaire le plan
          </Button>
        </div>
      )}
      {!writing && !skill.plan && last?.status !== 'error' && (
        <div className={styles.actions}>
          {canAsk && (
            <>
              <Button icon={<SparkIcon />} onClick={ask}>
                Créer mon plan
              </Button>
              <InfoTip label="Le plan d'apprentissage">
                De trois à six étapes, de vos premiers pas à une preuve pour l'entretien. Hublot AI
                envoie à Google votre profil, vos réalisations et les annonces qui demandent cette
                compétence, jamais une note privée.
              </InfoTip>
            </>
          )}
          <AiKeyStatus />
        </div>
      )}

      <ConfirmDialog
        open={replacing}
        title="Refaire ce plan ?"
        confirmLabel="Refaire le plan"
        tone="primary"
        onCancel={() => setReplacing(false)}
        onConfirm={() => {
          setReplacing(false);
          ask();
        }}
      >
        Le nouveau plan remplace l'ancien et ses cases cochées. Hublot AI repart de ce que vous avez
        déjà fait.
      </ConfirmDialog>
    </div>
  );
}

function Steps({ skill, full }: { skill: Skill; full: boolean }) {
  const { mutateAsync: update } = useUpdateSkill();
  const toast = useToast();
  const id = useId();
  const steps = skill.plan?.steps ?? [];
  const current = steps.findIndex((step) => !step.done);

  const check = async (index: number, done: boolean) => {
    const steps_done = steps.map((step, i) => (i === index ? done : step.done));
    try {
      await update({ key: skill.key, patch: { steps_done } });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => {
        const detailed = step.detail !== '' && (full || index === current);
        return (
          // Deux étapes peuvent porter le même titre : leur place les distingue.
          <li key={index} className={styles.step} data-current={index === current || undefined}>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={step.done}
                aria-describedby={detailed ? `${id}-${index}` : undefined}
                onChange={(event) => void check(index, event.target.checked)}
              />
              <span className={styles.title}>{frenchSpacing(step.title)}</span>
            </label>
            {detailed && (
              <p id={`${id}-${index}`} className={styles.detail}>
                {frenchSpacing(step.detail)}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
