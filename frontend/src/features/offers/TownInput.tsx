/**
 * Un texte, et les communes qu'il peut désigner (motif ARIA « combobox » avec liste).
 * Le focus reste dans le champ : les flèches parcourent la liste, Entrée ou un clic
 * choisit, Échap la referme. Sans choix, le texte reste tel quel.
 */
import { type KeyboardEvent, useEffect, useId, useState } from 'react';
import type { Town } from '../../api/types';
import { type ControlProps, TextInput } from '../../design/components/Field';
import styles from './Offers.module.css';

interface TownInputProps extends ControlProps {
  value: string;
  placeholder: string;
  towns: readonly Town[];
  /** Aucune commune ne correspond : le texte sera cherché tel quel. */
  unknown: boolean;
  onText: (text: string) => void;
  onTown: (town: Town) => void;
  /** Vrai pendant la frappe, faux quand la personne quitte le champ. */
  onTyping: (typing: boolean) => void;
}

/** « 38000 et 38100 », « 35000 à 35700 », ou celui que la personne tape. */
function postalCode(codes: readonly string[], typed: string): string {
  const [first = '', second] = codes;
  const asked = /^\d+$/.test(typed) && codes.find((code) => code.startsWith(typed));
  if (asked || !second) return asked || first;
  return codes.length === 2 ? `${first} et ${second}` : `${first} à ${codes.at(-1)}`;
}

function countText(count: number, unknown: boolean): string {
  if (unknown) return 'Aucune commune à ce nom.';
  if (count === 0) return '';
  return count === 1 ? 'Une commune proposée.' : `${count} communes proposées.`;
}

export function TownInput({
  value,
  towns,
  unknown,
  onText,
  onTown,
  onTyping,
  ...control
}: TownInputProps) {
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(-1);
  const shown = open && towns.length > 0;
  // La liste a pu raccourcir pendant la frappe.
  const active = shown && position < towns.length ? position : -1;

  useEffect(() => {
    if (active >= 0)
      document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [listId, active]);

  const close = () => {
    setOpen(false);
    setPosition(-1);
  };
  const choose = (town: Town) => {
    onTown(town);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const last = towns.length - 1;
    const chosen = towns[active];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const down = event.key === 'ArrowDown';
      // Après la dernière commune, la première ; avant la première, la dernière.
      if (down) setPosition(active === last ? 0 : active + 1);
      else setPosition(active <= 0 ? last : active - 1);
    } else if (chosen && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      setPosition(event.key === 'Home' ? 0 : last);
    } else if (chosen && event.key === 'Enter') {
      // Une seconde fois, Entrée lance la recherche.
      event.preventDefault();
      choose(chosen);
    } else if (chosen && event.key === 'Tab') {
      choose(chosen);
    } else if (event.key === 'Enter') {
      // La recherche part avec ce texte.
      onTyping(false);
      close();
    } else if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  return (
    <>
      <TextInput
        {...control}
        className={styles.town}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={80}
        value={value}
        onChange={(event) => {
          onTyping(true);
          onText(event.target.value);
          setOpen(true);
          setPosition(-1);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          onTyping(false);
          close();
        }}
      />
      {shown && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Communes"
          className={styles.towns}
          // Le focus reste dans le champ : un clic sur la liste ne le quitte pas.
          onPointerDown={(event) => event.preventDefault()}
        >
          {towns.map((town, index) => (
            <li
              key={town.code}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              className={styles.townOption}
              onClick={() => choose(town)}
            >
              <span>{town.name}</span>
              <span className={styles.townDetail}>
                {postalCode(town.postal_codes, value.trim())}, {town.department}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && unknown && (
        <p aria-hidden="true" className={styles.towns}>
          Aucune commune à ce nom : ce texte sera cherché tel quel.
        </p>
      )}
      <span role="status" className="visually-hidden">
        {open && countText(towns.length, unknown)}
      </span>
    </>
  );
}
