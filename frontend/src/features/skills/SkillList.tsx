/**
 * Compétences à développer, les plus demandées d'abord. Quelques-unes suffisent
 * pour choisir : les autres attendent derrière un bouton.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { Skill, SkillStatus } from '../../api/types';
import { Button } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { PracticeLevel } from './Practice';
import { ShowMore } from './ShowMore';
import { SkillLink } from './SkillLink';
import styles from './Skills.module.css';
import { shortDemand } from './skillText';
import type { SetSkillStatus } from './useSkillStatus';

const SHOWN = 5;

/** Gestes d'une ligne : trier vite, sans ouvrir la fiche. */
const GESTURES: readonly { status: SkillStatus; label: string }[] = [
  { status: 'acquired', label: "Je l'ai déjà" },
  { status: 'ignored', label: 'Écarter' },
];

interface SkillListProps {
  title: string;
  skills: readonly Skill[];
  /** Nombre d'annonces lues : la barre pleine. */
  offersAnalyzed: number;
  onStatus: SetSkillStatus;
}

export function SkillList({ title, skills, offersAnalyzed, onStatus }: SkillListProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  /** Dernier geste : sa ligne va disparaître, et le bouton cliqué avec elle. */
  const gesture = useRef<{ key: string; row: number; button: number } | null>(null);

  // Le focus passe au même geste, une ligne plus bas : on trie à la chaîne.
  useEffect(() => {
    const done = gesture.current;
    if (!done || skills.some((skill) => skill.key === done.key)) return;
    gesture.current = null;
    const rows = list.current?.children ?? [];
    const row = rows[Math.min(done.row, rows.length - 1)];
    row?.querySelectorAll('button')[done.button]?.focus();
  }, [skills]);

  if (skills.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <div className={styles.listHead}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        <InfoTip label="Le classement">
          La barre montre la part de vos annonces qui demandent la compétence ; en foncé, celles qui
          l'exigent. Une exigence compte double d'un « plus ». Le hublot à côté d'un nom donne votre
          dernière note en simulation.
        </InfoTip>
      </div>
      <ul ref={list} className={styles.list}>
        {(open ? skills : skills.slice(0, SHOWN)).map((skill, row) => (
          <li key={skill.key} className={styles.row}>
            <span className={styles.nameCell}>
              <SkillLink skill={skill.key} className={styles.name}>
                {skill.name}
              </SkillLink>
              <PracticeLevel practice={skill.practice} />
            </span>
            <Demand skill={skill} offersAnalyzed={offersAnalyzed} />
            <span className={styles.quiet}>{shortDemand(skill)}</span>
            <span className={styles.rowActions}>
              {GESTURES.map(({ status, label }, button) => (
                <Button
                  key={status}
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    gesture.current = { key: skill.key, row, button };
                    void onStatus(skill, status);
                  }}
                >
                  {label}
                  <span className="visually-hidden"> : {skill.name}</span>
                </Button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <ShowMore
        hidden={skills.length - SHOWN}
        open={open}
        onToggle={() => setOpen((shown) => !shown)}
      />
    </section>
  );
}

/** Part des annonces qui la demandent. Le texte voisin dit la même chose. */
function Demand({ skill, offersAnalyzed }: { skill: Skill; offersAnalyzed: number }) {
  const { total, required } = skill.offers;
  const share = (count: number) => `${(100 * count) / Math.max(offersAnalyzed, total, 1)}%`;
  return (
    <span className={styles.demand} aria-hidden="true" data-empty={total === 0 || undefined}>
      <span style={{ width: share(required) }} />
      <span style={{ width: share(total - required) }} />
    </span>
  );
}
