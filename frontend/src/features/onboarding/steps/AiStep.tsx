/**
 * Étape 4 : qui fait tourner l'IA. L'IA Hublot est incluse (quota quotidien) ;
 * la clé Gemini personnelle s'ajoute dans les paramètres ; l'IA locale est
 * réservée à la future application de bureau.
 */
import { useConfig } from '../../../api/system';
import { ChoiceCards } from '../../../design/components/Choices';
import { platform } from '../../../platform';
import styles from '../Onboarding.module.css';

export function AiStep() {
  const { data: config } = useConfig();
  const quota = config?.ai.daily_quota;

  return (
    <div className={styles.stack}>
      {config?.ai.mock_mode && (
        <p className={styles.notice}>
          Ce serveur tourne en mode démo : les réponses de l'IA sont simulées, mais tout le parcours
          reste utilisable.
        </p>
      )}
      <ChoiceCards<'hublot' | 'own_key' | 'local'>
        legend="Choisissez votre IA"
        name="ai_provider"
        value="hublot"
        columns={1}
        onChange={() => undefined}
        options={[
          {
            value: 'hublot',
            label: 'IA Hublot',
            badge: 'Incluse',
            description: quota
              ? `Prête à l'emploi : ${quota} requêtes par jour, sans rien configurer.`
              : "Prête à l'emploi, sans rien configurer.",
          },
          {
            value: 'own_key',
            label: 'Ma clé Gemini',
            description:
              'Sans quota quotidien. Vous pourrez ajouter votre clé à tout moment dans les paramètres.',
            disabled: true,
          },
          {
            value: 'local',
            label: 'IA locale',
            badge: platform.isDesktop ? undefined : "Bientôt sur l'app Windows & macOS",
            description: 'Le modèle tourne sur votre ordinateur : rien ne quitte votre machine.',
            disabled: true,
          },
        ]}
      />
      <p className={styles.muted}>
        Vos notes privées ne sont jamais envoyées à l'IA, quel que soit ce choix.
      </p>
    </div>
  );
}
