/**
 * Contrôle segmenté (choix exclusif court : vue tableau ou liste, filtre par
 * type). Rendu en boutons radio natifs dans un groupe étiqueté.
 */
import type { ReactNode } from 'react';
import styles from './Segmented.module.css';

interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedProps<T extends string> {
  label: string;
  name: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** `sm` : aussi bas que des puces compactes, sur une même ligne. */
  size?: 'sm' | 'md';
}

export function Segmented<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
  size = 'md',
}: SegmentedProps<T>) {
  return (
    <fieldset className={styles.group} data-size={size}>
      <legend className="visually-hidden">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className={styles.option}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className={styles.input}
          />
          <span className={styles.face}>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
