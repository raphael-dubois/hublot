/**
 * Suivi des compétences. Au-dessus de l'horizon, ce qui vient : la priorité du
 * moment, puis les autres compétences à développer, les plus demandées d'abord.
 * En dessous, ce qui est acquis.
 */
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useSkills, useWritePlan } from '../../api/skills';
import type { Skill, SkillStatus } from '../../api/types';
import { ButtonLink } from '../../design/components/Button';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useAutoReading } from '../ai/autoReadingContext';
import { PracticeLevel } from './Practice';
import { ReadingNotice } from './ReadingNotice';
import { ShowMore } from './ShowMore';
import { SkillChips } from './SkillChips';
import { SkillFocus } from './SkillFocus';
import { SkillList } from './SkillList';
import styles from './Skills.module.css';
import { SkillSheet } from './SkillSheet';
import { SkillLink } from './SkillLink';
import { planProgress } from './skillText';
import { useSkillStatus } from './useSkillStatus';

const CHIPS_SHOWN = 14;

export function SkillsTracker() {
  const skills = useSkills();
  const setStatus = useSkillStatus();
  const { mutate: writePlan } = useWritePlan();
  const { automatic } = useAutoReading();
  const [params, setParams] = useSearchParams();

  if (skills.isPending) return <LoadingState label="Chargement de vos compétences…" />;
  if (skills.isError)
    return (
      <ErrorState message={errorMessage(skills.error)} onRetry={() => void skills.refetch()} />
    );

  const { items, offers_analyzed, offers_todo } = skills.data;
  if (items.length === 0 && offers_todo === 0)
    return (
      <EmptyState
        title="Aucune compétence pour l'instant."
        hour="noon"
        action={<ButtonLink to="/app/applications?new=1">Ajouter une candidature</ButtonLink>}
      >
        Collez-y le texte d'une annonce : Hublot AI vous dira quoi travailler d'abord. Ajoutez aussi
        les compétences que vous avez dans{' '}
        <Link to="/app/settings?section=profile">votre profil</Link>.
      </EmptyState>
    );

  const having = (status: SkillStatus) => items.filter((skill) => skill.status === status);
  const learning = having('learning');
  const toLearn = having('to_learn');
  const focus = learning[0] ?? toLearn[0];

  // Commencer, c'est aussi demander le plan : un seul geste, si Hublot peut
  // lancer l'IA de lui-même. Sinon, le bouton « Créer mon plan » attend.
  const begin = (skill: Skill) => {
    void setStatus(skill, 'learning');
    if (automatic) writePlan(skill.key);
  };

  return (
    <div className={styles.tracker}>
      <ReadingNotice offersTodo={offers_todo} quiet={!focus} />
      <SkillFocus overview={skills.data} skill={focus} onBegin={begin} onStatus={setStatus} />
      <AlsoLearning skills={learning.slice(1)} />
      <SkillList
        title={focus && focus === toLearn[0] ? 'À développer ensuite' : 'À développer'}
        skills={toLearn.filter((skill) => skill !== focus)}
        offersAnalyzed={offers_analyzed}
        onStatus={setStatus}
      />
      <hr className={styles.horizon} />
      <Acquired skills={having('acquired')} ignored={having('ignored')} />
      <SkillSheet
        skill={items.find((skill) => skill.key === params.get('skill'))}
        offersAnalyzed={offers_analyzed}
        onStatus={setStatus}
        onClose={() => setParams({}, { replace: true, preventScrollReset: true })}
      />
    </div>
  );
}

/** Les autres compétences en cours : leur prochaine étape suffit. */
function AlsoLearning({ skills }: { skills: Skill[] }) {
  const id = useId();
  if (skills.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        Aussi en cours
      </h2>
      <ul className={styles.list}>
        {skills.map((skill) => (
          <li key={skill.key} className={styles.row} data-learning>
            <span className={styles.nameCell}>
              <SkillLink skill={skill.key} className={styles.name}>
                {skill.name}
              </SkillLink>
              <PracticeLevel practice={skill.practice} />
            </span>
            <span>
              {skill.plan
                ? (skill.plan.steps.find((step) => !step.done)?.title ?? 'À marquer acquise')
                : 'Plan à créer'}
            </span>
            <span className={styles.quiet}>{planProgress(skill)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Acquired({ skills, ignored }: { skills: Skill[]; ignored: Skill[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby={id} className={styles.acquired}>
      <h2 id={id} className={styles.sectionTitle}>
        Acquises
      </h2>
      {skills.length === 0 ? (
        <p className={styles.quiet}>
          Ajoutez celles que vous avez dans{' '}
          <Link to="/app/settings?section=profile">votre profil</Link> : Hublot cessera de vous les
          proposer.
        </p>
      ) : (
        <SkillChips
          label="Compétences acquises"
          skills={open ? skills : skills.slice(0, CHIPS_SHOWN)}
        />
      )}
      <ShowMore
        hidden={skills.length - CHIPS_SHOWN}
        open={open}
        onToggle={() => setOpen((shown) => !shown)}
      />
      {ignored.length > 0 && (
        <details className={styles.ignored}>
          <summary>
            {ignored.length > 1
              ? `${ignored.length} compétences écartées`
              : 'Une compétence écartée'}
          </summary>
          <SkillChips label="Compétences écartées" skills={ignored} />
        </details>
      )}
    </section>
  );
}
