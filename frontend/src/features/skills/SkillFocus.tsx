/**
 * Au-dessus de l'horizon : ce qu'il y a à faire maintenant, dit en une phrase
 * par Hublot. La compétence en cours et son plan, sinon celle à commencer.
 *
 * Dans le hublot, le soleil se lève à mesure que les étapes sont cochées.
 */
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import type { Skill, SkillsOverview } from '../../api/types';
import { Porthole } from '../../components/Porthole';
import { Button, ButtonLink } from '../../design/components/Button';
import { frenchSpacing } from '../../lib/typography';
import { useAutoReading } from '../ai/autoReadingContext';
import { AskingOffersLine } from './AskingOffers';
import { LearningPlan } from './LearningPlan';
import { Practice } from './Practice';
import styles from './Skills.module.css';
import { demandSentence, planProgress, skillPath } from './skillText';
import type { SetSkillStatus } from './useSkillStatus';

interface SkillFocusProps {
  overview: SkillsOverview;
  /** Compétence en cours, sinon la plus demandée de celles à développer. */
  skill: Skill | undefined;
  onBegin: (skill: Skill) => void;
  onStatus: SetSkillStatus;
}

export function SkillFocus({ overview, skill, onBegin, onStatus }: SkillFocusProps) {
  const { current } = useAutoReading();
  const title = useRef<HTMLHeadingElement>(null);
  const acted = useRef(false);

  // Le bouton cliqué disparaît avec la compétence qu'il visait : le focus passe
  // au nouveau titre au lieu de se perdre.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    title.current?.focus({ preventScroll: true });
  }, [skill?.key, skill?.status]);

  if (!skill) {
    const reading = current !== null;
    if (overview.offers_analyzed > 0 && !reading)
      return (
        <Panel titleRef={title} title="Vous avez tout ce que vos annonces demandent." sun={1}>
          <p>La prochaine annonce que vous ajouterez sera comparée à votre profil.</p>
        </Panel>
      );
    return (
      <Panel
        titleRef={title}
        title={reading ? 'Hublot lit vos annonces.' : "Quelle compétence travailler d'abord ?"}
        sun={0}
        thinking={reading}
      >
        <p>
          {reading
            ? 'La compétence à travailler en premier apparaîtra ici.'
            : "Collez le texte d'une annonce dans une candidature : Hublot vous le dira."}
        </p>
        {!reading && (
          <div className={styles.actions}>
            <ButtonLink to="/app/applications">Ouvrir mes candidatures</ButtonLink>
          </div>
        )}
      </Panel>
    );
  }

  if (skill.status === 'learning') {
    const steps = skill.plan?.steps ?? [];
    const done = steps.filter((step) => step.done).length;
    const progress = planProgress(skill);
    return (
      <Panel titleRef={title} title={`En cours : ${skill.name}`} sun={done / (steps.length || 1)}>
        {progress && <p className={styles.quiet}>{progress}</p>}
        <LearningPlan
          skill={skill}
          onStatus={(target, status) => {
            acted.current = true;
            return onStatus(target, status);
          }}
        />
        <Practice skill={skill} />
        <ButtonLink
          to={skillPath(skill.key)}
          preventScrollReset
          variant="ghost"
          size="sm"
          className={styles.flush}
        >
          Ouvrir la fiche
        </ButtonLink>
      </Panel>
    );
  }

  const act = (action: () => void) => () => {
    acted.current = true;
    action();
  };
  return (
    <Panel titleRef={title} title={`À travailler d'abord : ${skill.name}`} sun={0}>
      <p>{demandSentence(skill, overview.offers_analyzed)}</p>
      {skill.offers.total > 0 && <AskingOffersLine skill={skill} />}
      <div className={styles.actions}>
        <Button onClick={act(() => onBegin(skill))}>Commencer</Button>
        <Button variant="secondary" onClick={act(() => void onStatus(skill, 'acquired'))}>
          Je l'ai déjà
        </Button>
        <Button variant="ghost" onClick={act(() => void onStatus(skill, 'ignored'))}>
          Écarter
        </Button>
      </div>
    </Panel>
  );
}

interface PanelProps {
  titleRef: RefObject<HTMLHeadingElement | null>;
  title: string;
  /** Hauteur du soleil, de 0 (à l'horizon) à 1 (levé). */
  sun: number;
  thinking?: boolean;
  children: ReactNode;
}

function Panel({ titleRef, title, sun, thinking = false, children }: PanelProps) {
  return (
    <section className={styles.focus} aria-labelledby="skills-focus">
      <div className={styles.porthole}>
        <Porthole sunElevation={sun} state={thinking ? 'thinking' : 'idle'} />
      </div>
      <h2 id="skills-focus" ref={titleRef} tabIndex={-1} className={styles.focusTitle}>
        {frenchSpacing(title)}
      </h2>
      <div className={styles.focusBody}>{children}</div>
    </section>
  );
}
