/**
 * Texte de l'indicateur d'IA (mode démo, clé personnelle ou quota restant).
 */
import { useAiSettings } from '../api/ai';

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Texte de l'indicateur, ou `null` tant que les réglages ne sont pas chargés. */
export function useQuotaText(): { text: string; low: boolean } | null {
  const { data } = useAiSettings();
  if (!data) return null;
  if (data.mock_mode) return { text: "Mode démo : l'IA est simulée, sans quota.", low: false };
  if (data.provider === 'own_key') {
    return {
      text: `Votre clé Gemini${data.key_last4 ? ` (…${data.key_last4})` : ''}, sans quota.`,
      low: false,
    };
  }
  if (!data.quota) return null;
  const left = Math.max(0, data.quota.limit - data.quota.used);
  const reset = timeFormat.format(new Date(data.quota.resets_at));
  return {
    text:
      left === 0
        ? `Quota IA du jour épuisé, rechargé à ${reset}.`
        : `${left} requête${left > 1 ? 's' : ''} IA restante${left > 1 ? 's' : ''} aujourd'hui sur ${data.quota.limit}.`,
    low: left <= Math.ceil(data.quota.limit * 0.1),
  };
}
