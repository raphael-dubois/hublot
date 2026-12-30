/**
 * Champs de formulaire. `Field` relie libellé, aide et message d'erreur au
 * contrôle (identifiants, `aria-describedby`, `aria-invalid`) et passe ces
 * attributs au contrôle par une fonction de rendu. `TextInput`, `TextArea`
 * et `Select` sont les contrôles natifs mis en forme.
 */
import { type ComponentProps, type ReactNode, useId } from 'react';
import styles from './Field.module.css';
import { AlertIcon, SparkIcon } from './icons';

export interface ControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

interface FieldProps {
  label: ReactNode;
  /** Infobulle « ? » à côté du libellé (`InfoTip`). */
  info?: ReactNode;
  /** Aide courte, toujours visible. Le détail va dans `info`. */
  hint?: ReactNode;
  error?: string;
  /** Mention « obligatoire » à côté du libellé. */
  required?: boolean;
  /** Mention « facultatif » à côté du libellé. */
  optional?: boolean;
  /** Masque le libellé visuellement (il reste lu par les lecteurs d'écran). */
  hideLabel?: boolean;
  /** Valeur remplie par Hublot, à relire : surlignée tant que la personne n'y touche pas. */
  filled?: boolean;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}

export function Field({
  label,
  info,
  hint,
  error,
  required,
  optional,
  hideLabel,
  filled,
  className,
  children,
}: FieldProps) {
  const id = useId();
  const filledId = filled ? `${id}-filled` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [filledId, hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div
      className={[styles.field, className].filter(Boolean).join(' ')}
      data-invalid={error ? true : undefined}
      data-filled={filled || undefined}
    >
      <div className={styles.labelRow}>
        <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
          {label}
          {required && <span className={styles.mention}> (obligatoire)</span>}
          {optional && <span className={styles.mention}> (facultatif)</span>}
        </label>
        {filled && (
          <span id={filledId} className={styles.mark}>
            <SparkIcon size={14} />
            <span className="visually-hidden">Rempli par Hublot AI</span>
          </span>
        )}
        {info}
      </div>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          <span className="visually-hidden">Erreur : </span>
          {error}
        </p>
      )}
    </div>
  );
}

export function TextInput({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={[styles.control, className].filter(Boolean).join(' ')} {...rest} />;
}

export function TextArea({ className, ...rest }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={[styles.control, styles.textarea, className].filter(Boolean).join(' ')}
      {...rest}
    />
  );
}

export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select
      className={[styles.control, styles.select, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {children}
    </select>
  );
}

/** Message d'erreur général d'un formulaire (erreur serveur hors champ). */
export function FormAlert({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div className={styles.alert} role="alert">
      <AlertIcon size={20} />
      <div className={styles.alertText}>{children}</div>
    </div>
  );
}
