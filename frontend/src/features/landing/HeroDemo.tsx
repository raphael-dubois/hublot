/**
 * Démonstration vivante du héros : le hublot de Claire, recruteuse fictive,
 * lit une question à voix haute (synthèse vocale du navigateur) et l'horizon
 * ondule au rythme des mots. Rien ne bouge sans action de la personne,
 * hormis le lever de soleil d'ouverture.
 */
import { useEffect, useRef, useState } from 'react';
import { Porthole, type PortholeState } from '../../components/Porthole';
import { Button } from '../../design/components/Button';
import { canSpeak, speak, type SpeechHandle } from '../../lib/speech';
import { quoteFr } from '../../lib/typography';
import styles from './LandingPage.module.css';

const QUESTION = 'Bonjour Alex, pouvez-vous vous présenter en quelques minutes ?';

export function HeroDemo() {
  const [state, setState] = useState<PortholeState>('idle');
  const [getLevel, setGetLevel] = useState<(() => number) | undefined>(undefined);
  const handleRef = useRef<SpeechHandle | null>(null);
  const speechAvailable = canSpeak();

  useEffect(() => () => handleRef.current?.cancel(), []);

  const toggle = async () => {
    if (state === 'speaking') {
      handleRef.current?.cancel();
      setState('idle');
      return;
    }
    const handle = speak(QUESTION, 'fr');
    handleRef.current = handle;
    setGetLevel(() => handle.getLevel);
    setState('speaking');
    await handle.done;
    if (handleRef.current === handle) setState('idle');
  };

  return (
    <figure className={styles.demo}>
      <div className={styles.demoPorthole}>
        <Porthole hour="morning" state={state} getLevel={getLevel} sunrise />
      </div>
      <figcaption className={styles.demoCaption}>
        <span className={styles.demoName}>Claire, chargée de recrutement</span>
        <span className={styles.demoNote}>Recruteuse fictive, voix de synthèse</span>
      </figcaption>
      <blockquote className={styles.demoQuote}>
        <p>{quoteFr(QUESTION)}</p>
      </blockquote>
      <p className="visually-hidden" aria-live="polite">
        {state === 'speaking' ? 'Claire parle' : ''}
      </p>
      {speechAvailable && (
        <Button variant="secondary" size="sm" onClick={toggle} aria-pressed={state === 'speaking'}>
          {state === 'speaking' ? 'Arrêter la lecture' : 'Écouter la question'}
        </Button>
      )}
    </figure>
  );
}
