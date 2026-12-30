/**
 * Erreurs `VALIDATION_ERROR` du profil (`PUT /api/profile`, `PATCH
 * /api/account`) dans le formulaire de l'onboarding et des paramètres.
 *
 * L'API rattache chaque message au champ de **premier niveau** (contrat,
 * section 1.2) : une année invalide dans la troisième formation arrive sous
 * la clé `education`. Ces clés de liste ou d'objet n'ont pas de contrôle à
 * elles dans le formulaire : leur message rejoint l'alerte générale, précédé
 * du nom de la section, pour qu'aucune erreur ne reste invisible.
 */
import type { Path, UseFormSetError } from 'react-hook-form';
import type { OnboardingValues } from './schema';

/** Champs qui affichent eux-mêmes leur erreur, sous le contrôle. */
const FIELD_KEYS: readonly string[] = [
  'display_name',
  'situation',
  'contract_types',
  'target_role',
  'experience_level',
  'location',
  'interview_language',
  'skills',
  'summary',
];

/** Chemins précis d'un sous-champ (au cas où une API les enverrait). */
const NESTED_FIELD =
  /^(?:experiences\.\d+\.(?:title|company|start_date|end_date|description)|education\.\d+\.(?:degree|school|start_year|year)|current_job\.(?:title|company|since))$/;

/** Clés de liste ou d'objet : leur message va dans l'alerte, avec ce libellé. */
const SECTION_LABELS: Record<string, string> = {
  experiences: 'Expériences',
  education: 'Formations',
  current_job: 'Emploi actuel',
};

function lowerFirst(message: string): string {
  return message.charAt(0).toLowerCase() + message.slice(1);
}

/**
 * Place chaque erreur sous son champ quand il existe. Renvoie les messages
 * restants (à afficher dans l'alerte) et la première clé reçue (pour
 * revenir à la bonne étape de l'onboarding).
 */
export function placeProfileErrors(
  details: Record<string, string>,
  setError: UseFormSetError<OnboardingValues>,
): { leftovers: string[]; firstKey: string | null } {
  const leftovers: string[] = [];
  const entries = Object.entries(details);
  for (const [key, message] of entries) {
    if (FIELD_KEYS.includes(key) || NESTED_FIELD.test(key)) {
      setError(key as Path<OnboardingValues>, { type: 'server', message });
    } else if (key in SECTION_LABELS) {
      leftovers.push(`${SECTION_LABELS[key]} : ${lowerFirst(message)}`);
    } else {
      leftovers.push(message);
    }
  }
  return { leftovers, firstKey: entries[0]?.[0] ?? null };
}

/** Texte de l'alerte : une phrase d'introduction, puis les messages restants. */
export function profileErrorSummary(intro: string, leftovers: readonly string[]): string {
  return leftovers.length > 0 ? `${intro} ${leftovers.join(' ')}` : intro;
}
