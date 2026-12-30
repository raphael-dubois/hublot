/**
 * Les mots des agents, à côté de ce dont ils parlent : une annonce ouverte ou une
 * candidature. Les montrer suffit à les lire.
 */
import { useEffect } from 'react';
import { useSeeWords } from '../../api/agents';
import type { AgentWord } from '../../api/types';
import { quoteFr } from '../../lib/typography';
import { AgentSign } from './AgentSign';
import { momentText } from './visits';
import styles from './Words.module.css';

export function LeftWords({ words }: { words: readonly AgentWord[] }) {
  const { mutate: see } = useSeeWords();
  const unread = words
    .filter(({ seen_at }) => seen_at === null)
    .map(({ id }) => id)
    .join();
  useEffect(() => {
    if (unread) see(unread.split(','));
  }, [unread, see]);

  if (words.length === 0) return null;
  return (
    <section aria-label="Les mots de vos agents" className={`${styles.sheet} ${styles.left}`}>
      <AgentSign size={32} lit={false} />
      <div>
        {words.map((word) => (
          <div key={word.id}>
            <p className={styles.text}>{quoteFr(word.text)}</p>
            <p className={styles.signature}>
              {word.agent_name}, {momentText(word.created_at)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
