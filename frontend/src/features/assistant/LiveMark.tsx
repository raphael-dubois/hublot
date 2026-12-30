/**
 * Le signe de la conversation (56 px), au-dessus de la dernière réponse de
 * Hublot : assez grand pour que ses états se lisent. Pendant la réflexion, trois
 * points sautent dans la bulle et la lumière en fait le tour, « Hublot
 * réfléchit… » en italique à côté, jusqu'au premier mot ; ses lignes s'écrivent
 * avec la réponse, une coche se pose près du message à la fin, un point rouge
 * reste en cas d'échec. Celui de l'en-tête suit le même état, en petit.
 *
 * Décorative : la région `role="status"` d'`AssistantView` annonce l'état.
 */
import { SpeechMark } from '../../components/SpeechMark';
import { StrokeGlyph } from '../../components/StrokeGlyph';
import { getTypingGlyph } from '../../motion/glyphs';
import type { OrbState } from '../../motion/orb/types';
import styles from './Assistant.module.css';
import type { ThinkingLabel } from './motionOptions';

interface LiveMarkProps {
  state: OrbState;
  getLevel?: () => number;
  /** Ce qui accompagne l'orbe pendant la réflexion. */
  label?: ThinkingLabel;
}

export function LiveMark({ state, getLevel, label = 'text' }: LiveMarkProps) {
  const thinking = state === 'thinking';
  return (
    <div className={styles.liveMark} data-state={state} aria-hidden="true">
      <SpeechMark state={state} size={56} getLevel={getLevel} />
      {thinking && label === 'pill' && <span className={styles.pill}>Hublot AI réfléchit</span>}
      {thinking && label === 'text' && (
        <span className={styles.thinking}>Hublot AI réfléchit…</span>
      )}
      {thinking && label !== 'pill' && label !== 'text' && (
        <span className={styles.thinkingGlyph}>
          <StrokeGlyph glyph={getTypingGlyph(label)} height={label === 'spiral' ? 22 : 16} />
        </span>
      )}
    </div>
  );
}
