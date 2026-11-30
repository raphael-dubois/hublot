/**
 * Bascule « Note privée » : une note privée n'est jamais envoyée à l'IA,
 * dans aucun contexte (contrat, objet Note).
 */
import { Switch } from '../../design/components/Switch';
import { LockIcon } from '../../design/components/icons';

interface PrivateToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function PrivateToggle({ checked, onChange }: PrivateToggleProps) {
  return (
    <Switch
      checked={checked}
      onChange={onChange}
      icon={<LockIcon size={16} />}
      label="Note privée"
      description={
        checked
          ? "Jamais envoyée à l'IA : cette note reste exclue des analyses et de l'extraction de réalisations."
          : "Jamais envoyée à l'IA une fois activée. Utile pour les informations confidentielles."
      }
    />
  );
}
