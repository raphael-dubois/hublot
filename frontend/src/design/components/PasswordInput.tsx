/**
 * Champ mot de passe avec bouton « Afficher » / « Masquer ».
 */
import { type ComponentProps, useState } from 'react';
import { TextInput } from './Field';
import styles from './PasswordInput.module.css';

export function PasswordInput(props: Omit<ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={styles.row}>
      <TextInput {...props} type={visible ? 'text' : 'password'} className={styles.input} />
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={visible}
        aria-controls={props.id}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? 'Masquer' : 'Afficher'}
      </button>
    </div>
  );
}
