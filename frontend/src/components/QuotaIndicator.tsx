/**
 * Indicateur d'IA affiché à côté des actions IA et dans les paramètres :
 * mode démo, clé Gemini personnelle, ou requêtes restantes du quota Hublot.
 */
import { SparkIcon } from '../design/components/icons';
import styles from './QuotaIndicator.module.css';
import { useQuotaText } from './useQuotaText';

export function QuotaIndicator() {
  const quota = useQuotaText();
  if (!quota) return null;
  return (
    <p className={styles.quota} data-low={quota.low || undefined}>
      <SparkIcon size={14} />
      {quota.text}
    </p>
  );
}
