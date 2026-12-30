/**
 * Un texte court à recopier ailleurs (une adresse, une clé, un message), avec son
 * bouton. Si le navigateur refuse la copie, il se sélectionne d'un clic.
 */
import { useEffect, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { Button } from './Button';
import styles from './CopyText.module.css';
import { CheckIcon, CopyIcon } from './icons';

const COPIED_MS = 2_000;

interface CopyTextProps {
  value: string;
  /** Ce que c'est, avec son article : « l'adresse », pour les lecteurs d'écran. */
  what: string;
}

export function CopyText({ value, what }: CopyTextProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle');

  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('idle'), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copied = state === 'copied';
  return (
    <div className={styles.row}>
      <span className={styles.value} translate="no">
        {value}
      </span>
      <Button
        variant="secondary"
        size="sm"
        icon={copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
        onClick={() => void copyText(value).then((done) => setState(done ? 'copied' : 'refused'))}
      >
        {copied ? 'Copié' : 'Copier'} <span className="visually-hidden">{what}</span>
      </Button>
      <p role="status" className={styles.notice}>
        {state === 'refused' &&
          'Votre navigateur refuse la copie. Sélectionnez le texte, puis copiez-le.'}
      </p>
    </div>
  );
}
