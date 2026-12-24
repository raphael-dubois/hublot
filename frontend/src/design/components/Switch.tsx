/**
 * Interrupteur accessible (`role="switch"`), avec libellé, description
 * facultative et pictogramme.
 */
import { type ReactNode, useId } from 'react';
import styles from './Switch.module.css';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  /** Infobulle « ? » à côté du libellé (`InfoTip`). */
  info?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
}

export function Switch({
  checked,
  onChange,
  label,
  info,
  description,
  icon,
  disabled,
}: SwitchProps) {
  const id = useId();
  return (
    <div className={styles.row} data-checked={checked || undefined}>
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-describedby={description ? `${id}-description` : undefined}
        className={styles.switch}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.thumb} />
      </button>
      <div className={styles.text}>
        <div className={styles.labelRow}>
          <label htmlFor={id} className={styles.label}>
            {icon}
            {label}
          </label>
          {info}
        </div>
        {description && (
          <p id={`${id}-description`} className={styles.description}>
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
