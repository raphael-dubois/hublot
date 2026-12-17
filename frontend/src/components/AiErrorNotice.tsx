/**
 * Message d'erreur d'une action IA, avec la sortie adaptée à chaque code du
 * contrat : sans clé Gemini, on propose de l'ajouter ; une clé refusée se
 * vérifie dans les paramètres ; une erreur passagère se réessaie.
 */
import { isApiError } from '../api/client';
import { Button, ButtonLink } from '../design/components/Button';
import { errorMessage } from '../lib/errors';
import styles from './AiErrorNotice.module.css';
import { SETTINGS_AI } from './AiKeyStatus';

interface AiErrorNoticeProps {
  error: unknown;
  onRetry?: () => void;
}

export function AiErrorNotice({ error, onRetry }: AiErrorNoticeProps) {
  const message = errorMessage(error);
  let action = null;
  if (isApiError(error, 'AI_NOT_CONFIGURED')) {
    action = (
      <ButtonLink to={SETTINGS_AI} size="sm">
        Ajouter ma clé Gemini
      </ButtonLink>
    );
  } else if (isApiError(error, 'AI_KEY_INVALID')) {
    action = (
      <ButtonLink to={SETTINGS_AI} size="sm" variant="secondary">
        Vérifier ma clé Gemini
      </ButtonLink>
    );
  } else if (
    onRetry &&
    (isApiError(error, 'AI_PROVIDER_ERROR') || isApiError(error, 'NETWORK_ERROR'))
  ) {
    action = (
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Réessayer
      </Button>
    );
  }
  return (
    <div className={styles.notice} role="alert">
      <p>{message}</p>
      {action}
    </div>
  );
}
