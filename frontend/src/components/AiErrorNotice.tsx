/**
 * Message d'erreur d'une action IA, avec la sortie adaptée à chaque code du
 * contrat : sans clé Gemini, on propose de l'ajouter ; une clé refusée se
 * vérifie dans les paramètres ; une erreur passagère se réessaie.
 */
import { isApiError } from '../api/client';
import { Button, ButtonLink, type ButtonVariant } from '../design/components/Button';
import { AlertIcon } from '../design/components/icons';
import { errorMessage } from '../lib/errors';
import styles from './AiErrorNotice.module.css';
import { SETTINGS_AI } from './AiKeyStatus';

interface AiErrorNoticeProps {
  error: unknown;
  onRetry?: () => void;
  /** Mène à la clé quand un lien vers les paramètres ne convient pas (inscription). */
  onOpenKey?: () => void;
}

export function AiErrorNotice({ error, onRetry, onOpenKey }: AiErrorNoticeProps) {
  const message = errorMessage(error);
  const keyAction = (label: string, variant: ButtonVariant) =>
    onOpenKey ? (
      <Button size="sm" variant={variant} onClick={onOpenKey}>
        {label}
      </Button>
    ) : (
      <ButtonLink to={SETTINGS_AI} size="sm" variant={variant}>
        {label}
      </ButtonLink>
    );
  let action = null;
  if (isApiError(error, 'AI_NOT_CONFIGURED')) {
    action = keyAction('Ajouter ma clé Gemini', 'primary');
  } else if (isApiError(error, 'AI_KEY_INVALID')) {
    action = keyAction('Vérifier ma clé Gemini', 'secondary');
  } else if (
    onRetry &&
    (isApiError(error, 'AI_PROVIDER_ERROR') ||
      isApiError(error, 'NETWORK_ERROR') ||
      isApiError(error, 'RATE_LIMITED'))
  ) {
    action = (
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Réessayer
      </Button>
    );
  }
  return (
    <div className={styles.notice} role="alert">
      <div className={styles.message}>
        <AlertIcon size={20} />
        <p>{message}</p>
      </div>
      {action}
    </div>
  );
}
