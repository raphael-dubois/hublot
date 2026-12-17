/**
 * Texte d'une réponse de Hublot : du texte brut, découpé en paragraphes
 * (lignes vides) et en listes courtes (lignes qui commencent par « - »).
 * Rien n'est interprété comme du HTML.
 */
import { Fragment } from 'react';
import { frenchSpacing } from '../../lib/typography';
import { splitBlocks } from './answerBlocks';

export function AnswerText({ text }: { text: string }) {
  return (
    <>
      {splitBlocks(text).map((block, i) =>
        block.kind === 'list' ? (
          <ul key={i}>
            {block.items.map((item, j) => (
              <li key={j}>{frenchSpacing(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {frenchSpacing(line)}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </>
  );
}
