/**
 * Ce que Hublot remplit dans le formulaire d'une candidature.
 *
 * Il n'écrit que dans un champ vide, ou encore tel qu'il l'a rempli : dès que la
 * personne modifie une valeur, elle est à elle. Une seconde annonce remplace
 * donc ce que la première avait rempli, jamais ce qui a été tapé.
 */
import { useState } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import type { ApplicationFormValues, AutoValues } from './applicationForm';

type AutoField = keyof AutoValues;

export function useAutoFill({
  control,
  getValues,
  setValue,
  clearErrors,
}: UseFormReturn<ApplicationFormValues>) {
  const [filled, setFilled] = useState<AutoValues>({});
  const values = useWatch({ control });

  /** Remplit les champs permis ; renvoie le nombre de ceux qui ont une valeur. */
  const fill = (found: AutoValues): number => {
    const names = (Object.keys(found) as AutoField[]).filter(
      (name) => getValues(name) === '' || getValues(name) === filled[name],
    );
    for (const name of names) {
      setValue(name, found[name] ?? '');
      if (found[name]) clearErrors(name);
    }
    setFilled((before) => ({
      ...before,
      ...Object.fromEntries(names.map((name) => [name, found[name]])),
    }));
    return names.filter((name) => found[name]).length;
  };

  /** Vrai tant que la personne n'a pas touché à la valeur mise par Hublot. */
  const isFilled = (name: AutoField): boolean =>
    Boolean(filled[name]) && values[name] === filled[name];

  return { fill, isFilled };
}
