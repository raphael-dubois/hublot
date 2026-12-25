/**
 * Compétences à travailler pendant la simulation : trois au plus, celles à
 * développer d'abord. Sans compétence dans le suivi, rien ne s'affiche.
 */
import { useState } from 'react';
import { useSkills } from '../../api/skills';
import type { SkillStatus } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ChipGroup } from '../../design/components/Choices';
import { InfoTip } from '../../design/components/InfoTip';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import styles from './Interviews.module.css';

const MAX_FOCUS_SKILLS = 3;
/** Compétences montrées d'emblée ; les autres se déplient. */
const SHOWN = 8;

interface FocusSkillsProps {
  /** Noms choisis : l'API les garde tels quels. */
  chosen: string[];
  onChange: (names: string[]) => void;
  /** Compétence d'où vient la personne : en tête, même sortie du suivi. */
  from?: string;
}

export function FocusSkills({ chosen, onChange, from }: FocusSkillsProps) {
  const skills = useSkills();
  const [open, setOpen] = useState(false);

  const having = (status: SkillStatus) =>
    (skills.data?.items ?? []).filter((skill) => skill.status === status).map(({ name }) => name);
  const first = new Set([...(from ? [from] : []), ...having('learning'), ...having('to_learn')]);
  const all = [...new Set([...first, ...having('acquired'), ...chosen])];
  // Les acquises restent repliées, sauf si la personne n'a que celles-là.
  const count = Math.min(first.size, SHOWN) || SHOWN;
  const shown = all.filter((name, i) => open || i < count || chosen.includes(name));
  if (skills.isSuccess && all.length === 0) return null;

  return (
    <div className={styles.focus}>
      <div className={styles.focusHead}>
        <span className={styles.focusLabel} aria-hidden="true">
          Compétences à travailler <span className={styles.mention}>(jusqu'à trois)</span>
        </span>
        <InfoTip label="Les compétences à travailler">
          Le recruteur leur consacre la plupart de ses questions, en lien avec le poste, et cherche
          des exemples vécus. Votre bilan donnera une note et un conseil pour chacune.
        </InfoTip>
      </div>
      <ChipGroup
        legend="Compétences à travailler (jusqu'à trois)"
        hideLegend
        size="sm"
        values={chosen}
        onChange={onChange}
        options={shown.map((name) => ({
          value: name,
          label: name,
          disabled: chosen.length >= MAX_FOCUS_SKILLS && !chosen.includes(name),
        }))}
      >
        {(open || shown.length < all.length) && (
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Réduire la liste' : `${all.length - shown.length} de plus`}
          </Button>
        )}
      </ChipGroup>
      {skills.isPending && <LoadingState label="Chargement de vos compétences…" />}
      {skills.isError && (
        <ErrorState message={errorMessage(skills.error)} onRetry={() => void skills.refetch()} />
      )}
    </div>
  );
}
