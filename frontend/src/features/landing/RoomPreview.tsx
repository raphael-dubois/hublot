/**
 * Aperçu statique de la salle d'entretien pour la page d'accueil. Ce n'est
 * qu'une illustration : elle est inerte (`inert`) et décrite en une phrase
 * pour les lecteurs d'écran.
 */
import { Porthole } from '../../components/Porthole';
import { quoteFr } from '../../lib/typography';
import styles from './LandingPage.module.css';

const LEVELS = [0.25, 0.45, 0.7, 0.9, 0.6, 0.8, 0.5, 0.35, 0.55, 0.3, 0.2, 0.4];

export function RoomPreview() {
  return (
    <figure className={styles.previewFigure}>
      <figcaption className="visually-hidden">
        Aperçu de la salle d'entretien : le hublot de Thomas, lead développeur, la question en
        sous-titre et le bouton « J'ai terminé ».
      </figcaption>
      <div className={styles.preview} inert aria-hidden="true">
        <div className={styles.previewTop}>
          <span>Arrêter l'entretien</span>
          <span className="tabular">Question 2 sur 6</span>
        </div>
        <div className={styles.previewPorthole}>
          <Porthole hour="noon" tone="night" />
        </div>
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
