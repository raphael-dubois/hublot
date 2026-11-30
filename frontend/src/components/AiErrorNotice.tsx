/**
 * Message d'erreur d'une action IA, avec la sortie adaptée à chaque code du
 * contrat : quota atteint ou IA non configurée renvoient vers l'ajout d'une
 * clé Gemini ; une erreur passagère du fournisseur propose de réessayer.
 */
import { isApiError } from '../api/client';
import { Button, ButtonLink } from '../design/components/Button';
import { errorMessage } from '../lib/errors';
import styles from './AiErrorNotice.module.css';

interface AiErrorNoticeProps {
  error: unknown;
  onRetry?: () => void;
}

const SETTINGS_AI = '/app/settings?section=ai';

export function AiErrorNotice({ error, onRetry }: AiErrorNoticeProps) {
  const message = errorMessage(error);
  let action = null;
  if (isApiError(error, 'AI_QUOTA_EXCEEDED')) {
    action = (
      <ButtonLink to={SETTINGS_AI} size="sm">
        Ajouter ma clé Gemini
      </ButtonLink>
    );
  } else if (isApiError(error, 'AI_NOT_CONFIGURED') || isApiError(error, 'AI_KEY_INVALID')) {
    action = (
      <ButtonLink to={SETTINGS_AI} size="sm" variant="secondary">
        Ouvrir les réglages IA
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
