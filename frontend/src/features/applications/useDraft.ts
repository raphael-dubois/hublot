/**
 * Saisie en cours d'un champ dont la valeur vit dans l'adresse. Le champ garde
 * ce que la personne tape, et suit l'adresse quand elle change autrement : « Tout
 * effacer », un filtre enregistré, un lien du menu.
 */
import { useState } from 'react';

/** `toValue` : ce que l'adresse garderait de la saisie (« lyon  » → « lyon »). */
export function useDraft(value: string, toValue: (draft: string) => string = (draft) => draft) {
  const [draft, setDraft] = useState(value);
  const [known, setKnown] = useState(value);
  if (value !== known) {
    setKnown(value);
    // Sans ce test, l'espace tapé entre deux mots disparaîtrait à l'envoi.
    if (toValue(draft) !== value) setDraft(value);
  }
  return [draft, setDraft] as const;
}
