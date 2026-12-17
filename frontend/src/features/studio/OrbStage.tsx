/**
 * La scène du Studio : une orbe sur son fond (Nuit ou jour), avec l'annonce
 * de son état en texte, comme le fera l'appelant dans l'application.
 */
import { Orb } from '../../components/Orb';
import type { OrbState } from '../../motion/orb/types';
import styles from './Studio.module.css';
import type { StudioTone } from './studioParams';

const ANNOUNCEMENTS: Record<OrbState, string> = {
  idle: "L'orbe est au repos.",
  speaking: "L'orbe parle.",
  listening: "L'orbe vous écoute.",
  thinking: "L'orbe réfléchit.",
  done: "L'orbe a terminé.",
  error: "L'orbe signale une erreur.",
};

interface OrbStageProps {
  state: OrbState;
  variant: string;
  tone: StudioTone;
  size: number;
  getLevel: () => number;
  /** Plein écran, sans annonce visible (enregistrements). */
  solo?: boolean;
}

export function OrbStage({ state, variant, tone, size, getLevel, solo = false }: OrbStageProps) {
  return (
    <div className={solo ? styles.soloStage : styles.stage} data-surface={tone}>
      <Orb state={state} variant={variant} tone={tone} size={size} getLevel={getLevel} />
      <p className={solo ? 'visually-hidden' : styles.announcement} aria-live="polite">
        {ANNOUNCEMENTS[state]}
      </p>
    </div>
  );
}
