/**
 * L'orbe de la conversation (56 px), au-dessus de la dernière réponse de
 * Hublot : assez grande pour que ses états se lisent. Pendant la réflexion, la
 * lumière fait le tour du cadre, « Hublot réfléchit… » en italique à côté,
 * jusqu'au premier mot ; elle parle pendant que la réponse s'écrit, pose sa
 * coche près du message à la fin, rougit en cas d'échec. Celle de l'en-tête
 * suit le même état, en petit.
 *
 * Décorative : la région `role="status"` d'`AssistantView` annonce l'état.
 */
import { Orb } from '../../components/Orb';
import { StrokeGlyph } from '../../components/StrokeGlyph';
import { getTypingGlyph } from '../../motion/glyphs';
import type { OrbState } from '../../motion/orb/types';
import styles from './Assistant.module.css';
import type { ThinkingLabel } from './motionOptions';

interface LiveOrbProps {
  state: OrbState;
  getLevel?: () => number;
  /** Ce qui accompagne l'orbe pendant la réflexion. */
  label?: ThinkingLabel;
}

export function LiveOrb({ state, getLevel, label = 'text' }: LiveOrbProps) {
  const thinking = state === 'thinking';
  return (
    <div className={styles.liveOrb} data-state={state} aria-hidden="true">
      <Orb state={state} tone="day" size={56} fit="tight" getLevel={getLevel} />
      {thinking && label === 'pill' && <span className={styles.pill}>Hublot réfléchit</span>}
      {thinking && label === 'text' && <span className={styles.thinking}>Hublot réfléchit…</span>}
      {thinking && label !== 'pill' && label !== 'text' && (
        <span className={styles.thinkingGlyph}>
          <StrokeGlyph glyph={getTypingGlyph(label)} height={label === 'spiral' ? 22 : 16} />
        </span>
      )}
    </div>
  );
}
