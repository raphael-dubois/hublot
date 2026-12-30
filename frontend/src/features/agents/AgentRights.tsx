/**
 * Ce qu'un agent peut faire : lire les offres, toujours ; lire le parcours, si la
 * personne le veut. Les mêmes mots avant l'accord et dans les réglages.
 */
import { CheckIcon } from '../../design/components/icons';
import { Switch } from '../../design/components/Switch';
import styles from './Agents.module.css';

interface AgentRightsProps {
  readsProfile: boolean;
  disabled?: boolean;
  onChange: (readsProfile: boolean) => void;
}

export function AgentRights({ readsProfile, disabled, onChange }: AgentRightsProps) {
  return (
    <div className={styles.rights}>
      <div className={styles.always}>
        <span className={styles.check} aria-hidden="true">
          <CheckIcon size={14} />
        </span>
        <div>
          <p className={styles.right}>Lire vos recherches et leurs offres</p>
          <p className={styles.detail}>Toujours, tant qu'il a accès à votre compte.</p>
        </div>
      </div>
      <Switch
        checked={readsProfile}
        disabled={disabled}
        onChange={onChange}
        label="Lire votre profil et vos candidatures"
        description="Ses réponses tiennent alors compte de votre parcours. Votre journal de bord et vos notes restent hors de sa vue."
      />
    </div>
  );
}

/** Ce qu'aucun agent ne peut faire, quels que soient ses droits. */
export function AgentLimits() {
  return (
    <p className={styles.hint}>
      Un agent ne postule pas, n'écrit à personne et ne supprime rien. Il ne voit ni votre clé
      Gemini ni votre mot de passe.
    </p>
  );
}
