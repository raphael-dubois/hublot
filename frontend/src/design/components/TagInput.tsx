/**
 * Saisie rapide de mots-clés (compétences, étiquettes) : Entrée ou virgule
 * ajoute le mot, Retour arrière sur un champ vide retire le dernier.
 */
import { type KeyboardEvent, useState } from 'react';
import type { ControlProps } from './Field';
import styles from './TagInput.module.css';
import { CloseIcon } from './icons';

interface TagInputProps extends ControlProps {
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  /** Nombre maximal de mots (celui de l'API pour ce champ). */
  maxTags?: number;
  /** Longueur maximale d'un mot (celle de l'API pour ce champ). */
  maxTagLength?: number;
}

export function TagInput({
  value,
  onChange,
  placeholder,
  maxTags = 30,
  maxTagLength,
  ...control
}: TagInputProps) {
  const [draft, setDraft] = useState('');

  const add = (raw: string) => {
    const tag = raw.trim().replace(/,$/, '').trim();
    if (
      !tag ||
      value.some((t) => t.toLowerCase() === tag.toLowerCase()) ||
      value.length >= maxTags
    ) {
      setDraft('');
      return;
    }
    onChange([...value, tag]);
    setDraft('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add(draft);
    } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className={styles.box}>
      {value.length > 0 && (
        <ul className={styles.tags} aria-label="Éléments ajoutés">
          {value.map((tag) => (
            <li key={tag} className={styles.tag}>
              {tag}
              <button
                type="button"
                className={styles.remove}
                aria-label={`Retirer ${tag}`}
                onClick={() => onChange(value.filter((t) => t !== tag))}
              >
                <CloseIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        {...control}
        className={styles.input}
        value={draft}
        maxLength={maxTagLength}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => draft && add(draft)}
      />
    </div>
  );
}
