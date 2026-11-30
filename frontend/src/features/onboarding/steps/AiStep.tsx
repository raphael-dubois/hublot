/**
 * Étape 4 : qui fait tourner l'IA. Le choix est enregistré tout de suite
 * (`PUT /api/ai/settings`), indépendamment du profil : une clé Gemini est
 * testée par le serveur avant d'être acceptée.
 */
import { AiProviderPicker } from '../../ai/AiProviderPicker';
import styles from '../Onboarding.module.css';

export function AiStep() {
  return (
    <div className={styles.stack}>
      <AiProviderPicker />
      <p className={styles.muted}>
        Vos notes privées ne sont jamais envoyées à l'IA, quel que soit ce choix.
      </p>
    </div>
  );
}
