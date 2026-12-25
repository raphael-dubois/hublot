/**
 * Texte d'une réponse de Hublot : du texte brut, découpé en paragraphes
 * (lignes vides) et en listes courtes (lignes qui commencent par « - »).
 * Rien n'est interprété comme du HTML.
 *
 * Pendant le flux (`streaming`), chaque nouveau mot apparaît en fondu et une
 * petite aube suit le bout du texte, son soleil porté par les mots (pas un
 * curseur qui clignote). Les mots déjà là gardent leur clé : seuls les
 * nouveaux s'animent. Le texte en cours n'est pas annoncé mot à mot.
 */
import { Fragment, type ReactNode } from 'react';
import { Orb } from '../../components/Orb';
import { frenchSpacing } from '../../lib/typography';
import { splitBlocks } from './answerBlocks';
import styles from './Assistant.module.css';
import type { AnswerStream } from './motionOptions';

interface AnswerTextProps {
  text: string;
  streaming?: boolean;
  /** Arrivée du texte pendant le flux (`APP_MOTION.stream` par défaut). */
  stream?: AnswerStream;
}

/** Les mots qui arrivent, comme une voix régulière. */
const writingLevel = () => 0.35 + 0.4 * Math.abs(Math.sin(performance.now() / 110));

/** Les mots d'une ligne, avec leurs espaces, chacun dans son élément. */
function words(line: string, fade: boolean): ReactNode {
  if (!fade) return line;
  return (line.match(/\S+\s*/g) ?? []).map((word, index) => (
    <span key={index} className={styles.word}>
      {word}
    </span>
  ));
}

export function AnswerText({ text, streaming = false, stream = 'words-quill' }: AnswerTextProps) {
  const blocks = splitBlocks(text);
  const fade = streaming && (stream === 'words' || stream === 'words-quill');
  const quill =
    streaming && (stream === 'quill' || stream === 'words-quill') ? (
      <Orb
        state="speaking"
        tone="day"
        size={22}
        fit="tight"
        getLevel={writingLevel}
        className={styles.quill}
      />
    ) : null;

  return (
    <>
      {blocks.map((block, i) => {
        const last = i === blocks.length - 1;
        return block.kind === 'list' ? (
          <ul key={i}>
            {block.items.map((item, j) => (
              <li key={j}>
                {words(frenchSpacing(item), fade)}
                {last && j === block.items.length - 1 && quill}
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {words(frenchSpacing(line), fade)}
              </Fragment>
            ))}
            {last && quill}
          </p>
        );
      })}
      {blocks.length === 0 && quill && <p>{quill}</p>}
    </>
  );
}
