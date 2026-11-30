/**
 * Boutons de Hublot. Forme « stade » (comme un hublot d'avion), réservée aux
 * actions (DESIGN.md, section 4). `ButtonLink` rend un lien de navigation
 * avec la même apparence.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import styles from './Button.module.css';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonLookProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icône décorative placée avant le libellé. */
  icon?: ReactNode;
}

export interface ButtonProps extends ButtonLookProps, ButtonHTMLAttributes<HTMLButtonElement> {
  /** Affiche un indicateur et désactive le bouton pendant une action. */
  loading?: boolean;
}

function classes(extra?: string): string {
  return [styles.button, extra].filter(Boolean).join(' ');
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={classes(className)}
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <Spinner size="sm" /> : icon}
      <span>{children}</span>
    </button>
  );
}

export type ButtonLinkProps = ButtonLookProps & LinkProps;

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link {...rest} className={classes(className)} data-variant={variant} data-size={size}>
      {icon}
      <span>{children}</span>
    </Link>
  );
}
