/**
 * « Hublot AI lit cette annonce… » : ce que Hublot est en train de faire, avec le
 * trait qui s'écrit, comme dans sa conversation. À placer dans une région
 * annoncée (`role="status"`) quand personne n'a cliqué.
 */
import type { ReactNode } from 'react';
import { getTypingGlyph } from '../motion/glyphs';
import styles from './AtWork.module.css';
import { StrokeGlyph } from './StrokeGlyph';

const WRITING = getTypingGlyph('writing');

export function AtWork({ children }: { children: ReactNode }) {
  return (
    <span className={styles.atWork}>
      <StrokeGlyph glyph={WRITING} height={12} className={styles.glyph} />
      <span>{children}</span>
    </span>
  );
}
