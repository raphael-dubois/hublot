/**
 * Choix multiples présentés en cartes (un seul choix, boutons radio natifs)
 * ou en puces (plusieurs choix, cases à cocher natives). Les contrôles natifs
 * restent présents : navigation au clavier et lecteurs d'écran fonctionnent
 * sans code supplémentaire.
 */
import type { ReactNode } from 'react';
import styles from './Choices.module.css';

export interface ChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

interface ChoiceCardsProps<T extends string> {
  legend: ReactNode;
  name: string;
  value: T | null;
  options: readonly ChoiceOption<T>[];
  onChange: (value: T) => void;
  error?: string;
  columns?: 1 | 2 | 3;
}

export function ChoiceCards<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  error,
  columns = 2,
}: ChoiceCardsProps<T>) {
  return (
    <fieldset className={styles.fieldset} aria-invalid={error ? true : undefined}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.cards} data-columns={columns}>
        {options.map((option) => (
          <label
            key={option.value}
            className={styles.card}
            data-disabled={option.disabled || undefined}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className={styles.input}
            />
            <span className={styles.cardBody}>
              <span className={styles.cardLabel}>
                {option.label}
                {option.badge && <span className={styles.badge}>{option.badge}</span>}
              </span>
              {option.description && (
                <span className={styles.cardDescription}>{option.description}</span>
              )}
            </span>
          </label>
        ))}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </fieldset>
  );
}

interface ChipGroupProps<T extends string> {
  legend: ReactNode;
  /** Masque la légende (elle reste lue) quand un libellé voisin l'affiche déjà. */
  hideLegend?: boolean;
  hint?: ReactNode;
  /** `sm` : puces compactes, pour en montrer beaucoup à la fois. */
  size?: 'sm' | 'md';
  values: readonly T[];
  options: readonly ChoiceOption<T>[];
  onChange: (values: T[]) => void;
  /** À la suite des puces : un bouton qui en montre d'autres, par exemple. */
  children?: ReactNode;
}

export function ChipGroup<T extends string>({
  legend,
  hideLegend,
  hint,
  size = 'md',
  values,
  options,
  onChange,
  children,
}: ChipGroupProps<T>) {
  const toggle = (value: T) =>
    onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value]);
  return (
    <fieldset className={styles.fieldset}>
      <legend className={hideLegend ? 'visually-hidden' : styles.legend}>{legend}</legend>
      {hint && <p className={styles.hint}>{hint}</p>}
      <div className={styles.chips} data-size={size}>
        {options.map((option) => (
          <label key={option.value} className={styles.chip}>
            <input
              type="checkbox"
              value={option.value}
              checked={values.includes(option.value)}
              disabled={option.disabled}
              onChange={() => toggle(option.value)}
              className={styles.input}
            />
            <span>{option.label}</span>
          </label>
        ))}
        {children}
      </div>
    </fieldset>
  );
}
