/**
 * Aperçu de la salle d'entretien pour la page d'accueil. Ce n'est qu'une
 * illustration : elle est inerte (`inert`) et décrite en une phrase pour les
 * lecteurs d'écran. L'orbe de Thomas y écoute une voix simulée, comme dans la
 * vraie salle (elle reste immobile quand le mouvement est réduit).
 */
import { useState } from 'react';
import { quoteFr } from '../../lib/typography';
import { createSpeechEnvelope } from '../../motion/voice';
import { RecruiterOrb } from '../interviews/room/RecruiterOrb';
import { recruiterOrbFor } from '../interviews/room/recruiterOrb';
import styles from './LandingPage.module.css';

const LEVELS = [0.25, 0.45, 0.7, 0.9, 0.6, 0.8, 0.5, 0.35, 0.55, 0.3, 0.2, 0.4];
const THOMAS = recruiterOrbFor('technical');

/** Une voix simulée (celle de la personne qui répond), lue à chaque image par l'orbe. */
function useSimulatedAnswer(): () => number {
  const [getLevel] = useState(() => {
    const voice = createSpeechEnvelope(97);
    let start: number | null = null;
    return () => {
      const now = performance.now();
      start ??= now;
      return voice((now - start) / 1000);
    };
  });
  return getLevel;
}

export function RoomPreview() {
  const getLevel = useSimulatedAnswer();
  return (
    <figure className={styles.previewFigure}>
      <figcaption className="visually-hidden">
        Aperçu de la salle d'entretien : l'orbe de Thomas, lead développeur, qui vous écoute, la
        question en sous-titre et le bouton « J'ai terminé ».
      </figcaption>
      <div className={styles.preview} inert aria-hidden="true">
        <div className={styles.previewTop}>
          <span>Arrêter l'entretien</span>
          <span className="tabular">Question 2 sur 6</span>
        </div>
        <RecruiterOrb
          className={styles.previewOrb}
          orb={THOMAS}
          state="listening"
          caption="Micro ouvert"
          getLevel={getLevel}
          size={216}
        />
        <p className={styles.previewName}>Thomas, lead développeur</p>
        <p className={styles.previewState}>Thomas vous écoute</p>
        <p className={styles.previewSubtitle}>
          {quoteFr(
            'Comment concevriez-vous une API de réservation capable de tenir un pic de trafic ?',
          )}
        </p>
        <div className={styles.previewMeter}>
          {LEVELS.map((level, i) => (
            <span key={i} style={{ height: `${level * 100}%` }} />
          ))}
        </div>
        <div className={styles.previewControls}>
          <span className={styles.previewRecord}>J'ai terminé</span>
          <span className={styles.previewTimer + ' tabular'}>1 min 48 restantes</span>
        </div>
      </div>
    </figure>
  );
}
