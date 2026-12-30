/**
 * Rappel affiché à côté des actions IA quand aucune clé Gemini n'est
 * enregistrée : sans clé, l'action échouerait. Il ne dit rien quand la clé
 * est là, ni en mode démo (le bandeau de l'application le signale déjà).
 */
import { useAiSettings } from '../api/ai';
import { Link } from 'react-router';
import { SparkIcon } from '../design/components/icons';
import styles from './AiKeyStatus.module.css';

export const SETTINGS_AI = '/app/settings?section=ai';

export function AiKeyStatus() {
  const { data } = useAiSettings();
  if (!data || data.has_own_key || data.mock_mode) return null;
  return (
    <p className={styles.status}>
      <SparkIcon size={14} />
      <span>
        Hublot AI a besoin de votre clé Gemini. <Link to={SETTINGS_AI}>Ajouter ma clé Gemini</Link>
      </span>
    </p>
  );
}
