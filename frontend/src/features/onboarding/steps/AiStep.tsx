/**
 * Étape « Votre IA » : la clé Gemini. Hublot n'héberge pas d'IA : la personne
 * crée sa clé dans Google AI Studio en suivant le guide, puis la colle. La clé
 * est testée par le serveur et enregistrée tout de suite (`PUT /api/ai/settings`),
 * indépendamment du profil. L'étape reste facultative : on peut continuer et
 * ajouter la clé plus tard dans les paramètres.
 */
import { GeminiKeyGuide } from '../../ai/GeminiKeyGuide';
import styles from '../Onboarding.module.css';

export function AiStep() {
  return (
    <div className={styles.stack}>
      <GeminiKeyGuide />
    </div>
  );
}
