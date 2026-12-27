/**
 * Hublot replié, en bas à droite : une bulle Papier dont le contour de « Le
 * Mot » dessine le bord. Elle suit l'échange même fenêtre fermée (elle
 * réfléchit, écrit, coche) ; au survol et au focus, ses lignes s'allongent ;
 * quand une réponse arrive fenêtre fermée, la lumière bat sur le contour et de
 * ligne en ligne jusqu'à l'ouverture.
 *
 * Le nom du bouton dit tout (« sa réponse est prête ») ; la bulle et ses
 * signes sont décoratifs. Variantes du Studio : `hover` et `ready`.
 */
import { type Ref, useEffect, useState } from 'react';
import { SpeechMark } from '../../components/SpeechMark';
import { useMediaQuery } from '../../lib/useMediaQuery';
import type { OrbMood, OrbState } from '../../motion/orb/types';
import { usePrefersReducedMotion } from '../../motion/usePrefersReducedMotion';
import styles from './AssistantLauncher.module.css';
import { type LauncherHover, type ReadySignal, launcherLabel } from './motionOptions';

/** « Signe de l'orbe » : trois petits signes, puis elle se tait. */
const NUDGES = 3;
const NUDGE_EVERY_MS = 4000;
const NUDGE_LENGTH_MS = 1300;

/** Téléphone et tablette : la bulle tient dans la barre du haut, plus petite. */
const BAR_QUERY = '(max-width: 64rem)';

interface AssistantLauncherProps {
  state: OrbState;
  getLevel?: () => number;
  busy: boolean;
  /** Une réponse est arrivée fenêtre fermée. */
  ready: boolean;
  onClick: () => void;
  hover?: LauncherHover;
  readySignal?: ReadySignal;
  /** Studio : montre le survol ou le focus sans interaction. */
  preview?: 'hover' | 'focus';
  ref?: Ref<HTMLButtonElement>;
}

const nudgeLevel = () => 0.55 + 0.25 * Math.sin(performance.now() / 90);

export function AssistantLauncher({
  state,
  getLevel,
  busy,
  ready,
  onClick,
  hover = 'wake',
  readySignal = 'light',
  preview,
  ref,
}: AssistantLauncherProps) {
  const reducedMotion = usePrefersReducedMotion();
  const inBar = useMediaQuery(BAR_QUERY);
  const [engaged, setEngaged] = useState(false);
  const [nudging, setNudging] = useState(false);
  const nudges = ready && readySignal === 'nudge' && !reducedMotion;

  useEffect(() => {
    if (!nudges) return undefined;
    let count = 0;
    let stop = 0;
    const timer = window.setInterval(() => {
      count += 1;
      setNudging(true);
      stop = window.setTimeout(() => setNudging(false), NUDGE_LENGTH_MS);
      if (count >= NUDGES) window.clearInterval(timer);
    }, NUDGE_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [nudges]);

  // L'échange en cours passe avant les réactions au survol.
  const active = engaged || preview !== undefined;
  const signing = nudging && nudges;
  let shown: OrbState | OrbMood = state;
  let level = getLevel;
  if (state === 'idle') {
    if (signing) {
      shown = 'speaking';
      level = nudgeLevel;
    } else if (active && hover === 'wake') shown = 'awake';
    else if (active && hover === 'listen') shown = 'listening';
    else if (ready && readySignal === 'light') shown = 'ready';
    else shown = 'folded';
  }

  return (
    <button
      ref={ref}
      type="button"
      className={styles.launcher}
      data-phase={state}
      data-hover={hover}
      data-preview={preview}
      data-ready={ready && readySignal !== 'none' ? readySignal : undefined}
      aria-label={launcherLabel(busy, ready)}
      onClick={onClick}
      onPointerEnter={() => setEngaged(true)}
      onPointerLeave={() => setEngaged(false)}
      onFocus={() => setEngaged(true)}
      onBlur={() => setEngaged(false)}
    >
      <span className={styles.orb}>
        <SpeechMark state={shown} getLevel={level} size={inBar ? 50 : 72} />
      </span>
      {ready && (readySignal === 'dot' || readySignal === 'ripple') && (
        <span className={styles.ripple} aria-hidden="true" />
      )}
      {ready && readySignal === 'dot' && <span className={styles.dot} aria-hidden="true" />}
    </button>
  );
}
