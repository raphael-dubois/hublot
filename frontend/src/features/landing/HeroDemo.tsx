/**
 * Démonstration vivante du héros : l'orbe de Claire, recruteuse fictive, la même
 * que dans la salle d'entretien. Elle se dessine à l'ouverture de la page, puis
 * lit une question à voix haute (synthèse vocale du navigateur) et son soleil
 * monte au rythme des mots.
 */
import { useEffect, useRef, useState } from 'react';
import { Orb, type OrbState } from '../../components/Orb';
import { Button } from '../../design/components/Button';
import { canSpeak, speak, type SpeechHandle } from '../../lib/speech';
import { quoteFr } from '../../lib/typography';
import { recruiterOrbFor, recruiterOrbStyle } from '../interviews/room/recruiterOrb';
import styles from './LandingPage.module.css';

const QUESTION = 'Bonjour Alex, pouvez-vous vous présenter en quelques minutes ?';
const CLAIRE = recruiterOrbFor('hr');

export function HeroDemo() {
  const [state, setState] = useState<OrbState>('idle');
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
      <Orb
        className={styles.demoOrb}
        state={state}
        variant={CLAIRE.variant}
        greets
        tone="day"
        size={360}
        getLevel={getLevel}
        style={recruiterOrbStyle(CLAIRE)}
      />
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
