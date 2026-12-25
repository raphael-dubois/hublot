/**
 * Compétences travaillées pendant la simulation : la note de chacune, un
 * conseil, et le geste suivant. Bonne note : la marquer acquise. Sinon :
 * s'entraîner encore.
 */
import { useRef } from 'react';
import { useAddSkill, useSkills } from '../../api/skills';
import type { Evaluation } from '../../api/types';
import { SCORE_CELEBRATION } from '../../components/motionVariants';
import { ScoreLevel } from '../../components/ScoreLevel';
import { Button, ButtonLink } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { CheckIcon } from '../../design/components/icons';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { frenchSpacing } from '../../lib/typography';
import { SkillLink } from '../skills/SkillLink';
import { practicePath } from '../skills/skillText';
import styles from './Interviews.module.css';

export function SkillScores({ scores }: { scores: Evaluation['skills'] }) {
  const tracker = useSkills();
  return (
    <section className={styles.section} aria-labelledby="skills-title">
      <div className={styles.focusHead}>
        <h2 id="skills-title" className={styles.sectionTitle}>
          Compétences travaillées
        </h2>
        <InfoTip label="La note d'une compétence">
          Elle vient de vos réponses, jamais de votre profil, et s'affiche aussi dans votre suivi. À
          partir de {SCORE_CELEBRATION}, vous pouvez marquer la compétence acquise.
        </InfoTip>
      </div>
      <ul className={styles.skillScores}>
        {scores.map(({ name, score, comment }) => {
          const skill = tracker.data?.items.find((item) => item.name === name);
          return (
            <li key={name} className={styles.skillScore}>
              <ScoreLevel score={score} size="lg" />
              <div>
                <h3 className={styles.rowTitle}>
                  {skill ? <SkillLink skill={skill.key}>{name}</SkillLink> : name}
                </h3>
                <p>{frenchSpacing(comment)}</p>
              </div>
              {score < SCORE_CELEBRATION ? (
                <ButtonLink to={practicePath(name)} variant="secondary" size="sm">
                  M'entraîner encore<span className="visually-hidden"> : {name}</span>
                </ButtonLink>
              ) : (
                !tracker.isPending && (
                  <MarkAcquired name={name} acquired={skill?.status === 'acquired'} />
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MarkAcquired({ name, acquired }: { name: string; acquired: boolean }) {
  const add = useAddSkill();
  const toast = useToast();
  const clicked = useRef(false);

  if (acquired)
    return (
      <span
        className={styles.acquired}
        tabIndex={-1}
        // Le bouton cliqué laisse sa place : le focus aussi.
        ref={(element) => {
          if (clicked.current) element?.focus();
          clicked.current = false;
        }}
      >
        <CheckIcon size={16} /> Acquise
      </span>
    );
  return (
    <Button
      size="sm"
      loading={add.isPending}
      onClick={() =>
        // Par son nom : l'API retrouve la compétence, même sous une autre écriture.
        add.mutate(
          { name, status: 'acquired' },
          {
            onSuccess: (skill) => {
              clicked.current = true;
              toast.success(
                skill.in_profile
                  ? `${skill.name} rejoint votre profil.`
                  : `${skill.name} est acquise.`,
              );
            },
            onError: (error) => toast.error(errorMessage(error)),
          },
        )
      }
    >
      Marquer acquise<span className="visually-hidden"> : {name}</span>
    </Button>
  );
}
