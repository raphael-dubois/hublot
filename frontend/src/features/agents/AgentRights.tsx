/**
 * Ce qu'un agent peut faire : lire les offres, toujours ; laisser des mots, lire le
 * parcours et proposer des recherches, si la personne le veut. Les mêmes phrases avant
 * l'accord et dans les réglages.
 */
import type { Agent } from '../../api/types';
import { CheckIcon } from '../../design/components/icons';
import { Switch } from '../../design/components/Switch';
import styles from './Agents.module.css';

/** Les droits que la personne donne ou retire. */
export type Rights = Pick<Agent, 'can_write' | 'can_read_profile' | 'can_propose_searches'>;

interface AgentRightsProps {
  rights: Rights;
  disabled?: boolean;
  onChange: (change: Partial<Rights>) => void;
}

export function AgentRights({ rights, disabled, onChange }: AgentRightsProps) {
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
        checked={rights.can_write}
        disabled={disabled}
        onChange={(can_write) => onChange({ can_write })}
        label="Vous laisser des mots"
        description="Sur Aujourd'hui, sur les offres et sur vos candidatures. Sans ce droit, il lit et vous répond chez lui."
      />
      <Switch
        checked={rights.can_read_profile}
        disabled={disabled}
        onChange={(can_read_profile) => onChange({ can_read_profile })}
        label="Lire votre profil et vos candidatures"
        description="Ses réponses tiennent alors compte de votre parcours. Votre journal de bord et vos notes restent hors de sa vue."
      />
      <Switch
        checked={rights.can_propose_searches}
        disabled={disabled}
        onChange={(can_propose_searches) => onChange({ can_propose_searches })}
        label="Vous proposer des recherches"
        description="Une nouvelle, ou un changement dans l'une des vôtres. Rien ne bouge tant que vous n'avez pas accepté ici, dans Hublot."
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
