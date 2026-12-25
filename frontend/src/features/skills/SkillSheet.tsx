/**
 * Fiche d'une compétence (`/app/skills?skill=<clé>`) : son statut et d'où il
 * vient, le plan en entier, l'entraînement, et les annonces qui la demandent.
 */
import { useId, useRef, useState } from 'react';
import { useResetSkill } from '../../api/skills';
import type { Skill, SkillStatus } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Drawer } from '../../design/components/Drawer';
import { Field, Select } from '../../design/components/Field';
import { useToast } from '../../design/components/toastContext';
import { SKILL_STATUSES } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { skillStatusLabels } from '../../lib/labels';
import { AskingOffersList } from './AskingOffers';
import { LearningPlan } from './LearningPlan';
import { Practice } from './Practice';
import styles from './Skills.module.css';
import { demandSentence, isOnlyMine, statusOrigin } from './skillText';
import type { SetSkillStatus } from './useSkillStatus';

interface SkillSheetProps {
  /** Compétence à montrer ; absente, le panneau est fermé. */
  skill: Skill | undefined;
  offersAnalyzed: number;
  onStatus: SetSkillStatus;
  onClose: () => void;
}

export function SkillSheet({ skill, offersAnalyzed, onStatus, onClose }: SkillSheetProps) {
  return (
    <Drawer
      open={skill !== undefined}
      onClose={onClose}
      title={skill?.name}
      description={skill && demandSentence(skill, offersAnalyzed)}
    >
      {skill && <Sheet key={skill.key} skill={skill} onStatus={onStatus} onClose={onClose} />}
    </Drawer>
  );
}

function Sheet({
  skill,
  onStatus,
  onClose,
}: Pick<SkillSheetProps, 'onStatus' | 'onClose'> & { skill: Skill }) {
  const id = useId();
  const reset = useResetSkill();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const status = useRef<HTMLSelectElement>(null);
  const mine = isOnlyMine(skill);
  const resetLabel = mine ? 'Retirer de mon suivi' : "Revenir à l'automatique";
  const inPlay = skill.status === 'to_learn' || skill.status === 'learning';

  const goAutomatic = () => {
    setConfirming(false);
    reset.mutate(skill.key, {
      onSuccess: () => {
        toast.success(mine ? `${skill.name} est retirée.` : `${skill.name} suit vos annonces.`);
        if (mine) onClose();
        // Le bouton disparaît : le focus revient au statut qu'il vient de changer.
        else status.current?.focus();
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  return (
    <div className={styles.sheet}>
      <div>
        <Field label="Statut" hint={statusOrigin(skill)}>
          {(c) => (
            <Select
              {...c}
              ref={status}
              value={skill.status}
              onChange={(event) => void onStatus(skill, event.target.value as SkillStatus)}
            >
              {SKILL_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {skillStatusLabels[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {skill.tracked && (
          <Button
            variant="ghost"
            size="sm"
            className={styles.flush}
            loading={reset.isPending}
            onClick={() => (skill.plan ? setConfirming(true) : goAutomatic())}
          >
            {resetLabel}
          </Button>
        )}
      </div>

      {(inPlay || skill.plan) && (
        <section aria-labelledby={`${id}-plan`}>
          <h3 id={`${id}-plan`} className={styles.sheetTitle}>
            Mon plan
          </h3>
          <LearningPlan
            skill={skill}
            full
            onStatus={(target, next) => {
              status.current?.focus();
              return onStatus(target, next);
            }}
          />
        </section>
      )}

      {(skill.status !== 'ignored' || skill.practice) && (
        <section aria-labelledby={`${id}-practice`}>
          <h3 id={`${id}-practice`} className={styles.sheetTitle}>
            En entretien
          </h3>
          <Practice skill={skill} />
        </section>
      )}

      {skill.offers.total > 0 && (
        <section aria-labelledby={`${id}-offers`}>
          <h3 id={`${id}-offers`} className={styles.sheetTitle}>
            Dans vos annonces
          </h3>
          <AskingOffersList skill={skill} />
        </section>
      )}

      <ConfirmDialog
        open={confirming}
        title={`${resetLabel} ?`}
        confirmLabel={resetLabel}
        loading={reset.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={goAutomatic}
      >
        Le plan et ses cases cochées seront effacés.
      </ConfirmDialog>
    </div>
  );
}
