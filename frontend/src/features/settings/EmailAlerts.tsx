/**
 * Alertes par e-mail : un interrupteur, puis, la première fois, le code reçu à l'adresse
 * du compte. Tant qu'il n'est pas recopié, Hublot n'écrit rien d'autre.
 */
import { type FormEvent, useId, useRef, useState } from 'react';
import { useConfirmEmail, useSwitchEmail } from '../../api/alerts';
import { isApiError } from '../../api/client';
import type { AlertSettings } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Field, TextInput } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { Switch } from '../../design/components/Switch';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import styles from './Alerts.module.css';

const CODE_LENGTH = 6;

export function EmailAlerts({ email }: { email: AlertSettings['email'] }) {
  const change = useSwitchEmail();
  const confirm = useConfirmEmail();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const pending = email.status === 'pending';

  const switchTo = (enabled: boolean, onSuccess?: () => void) => {
    confirm.reset();
    change.mutate(enabled, { onSuccess, onError: (error) => toast.error(errorMessage(error)) });
  };

  return (
    <div className={styles.email} ref={box}>
      <Switch
        // L'interrupteur suit le geste ; en cas d'échec, il revient avec un message.
        checked={change.isPending ? change.variables : email.status !== 'off'}
        disabled={change.isPending}
        onChange={(enabled) => switchTo(enabled)}
        label="Un e-mail le matin"
        info={
          <InfoTip label="L'e-mail du matin">
            Un seul message par jour, avec les nouvelles offres que vous n'avez pas encore vues.
            S'il n'y en a pas, rien ne part.
          </InfoTip>
        }
        description={
          pending
            ? `Un code est parti à ${email.address}.`
            : `Vers 8 h, à ${email.address}, s'il y a du nouveau.`
        }
      />
      {pending && (
        <CodeForm
          // Le code vient d'être demandé : la personne n'a plus qu'à l'écrire.
          autoFocus={change.isSuccess}
          error={confirm.error}
          confirming={confirm.isPending}
          resending={change.isPending}
          onChange={confirm.reset}
          onConfirm={(code) =>
            confirm.mutate(code, {
              onSuccess: () => {
                toast.success('Vos e-mails sont activés.');
                // Le formulaire s'en va : le focus revient à l'interrupteur.
                box.current?.querySelector<HTMLElement>('[role="switch"]')?.focus();
              },
            })
          }
          onResend={() =>
            switchTo(true, () => toast.success(`Un code est parti à ${email.address}.`))
          }
        />
      )}
    </div>
  );
}

interface CodeFormProps {
  autoFocus: boolean;
  /** Refus du serveur, pour le dernier code essayé. */
  error: Error | null;
  confirming: boolean;
  resending: boolean;
  onChange: () => void;
  onConfirm: (code: string) => void;
  onResend: () => void;
}

function CodeForm({
  autoFocus,
  error,
  confirming,
  resending,
  onChange,
  onConfirm,
  onResend,
}: CodeFormProps) {
  const titleId = useId();
  const [code, setCode] = useState('');
  const [incomplete, setIncomplete] = useState(false);

  const change = (value: string) => {
    // Un code collé peut porter des espaces.
    setCode(value.replace(/\D/g, '').slice(0, CODE_LENGTH));
    setIncomplete(false);
    onChange();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length === CODE_LENGTH) onConfirm(code);
    else setIncomplete(true);
  };
  const refusal = error && ((isApiError(error) && error.details?.code) || errorMessage(error));

  return (
    <form className={styles.code} onSubmit={submit} noValidate aria-labelledby={titleId}>
      <h3 id={titleId} className="visually-hidden">
        Confirmer votre adresse
      </h3>
      <Field
        label="Code reçu par e-mail"
        hint="Il est valable 30 minutes."
        error={incomplete ? 'Le code contient six chiffres.' : (refusal ?? undefined)}
      >
        {(control) => (
          <TextInput
            {...control}
            className={styles.digits}
            value={code}
            onChange={(event) => change(event.target.value)}
            autoFocus={autoFocus}
            inputMode="numeric"
            autoComplete="one-time-code"
          />
        )}
      </Field>
      <div className={styles.actions}>
        <Button type="submit" size="sm" loading={confirming}>
          Confirmer
        </Button>
        <Button
          variant="ghost"
          size="sm"
          loading={resending}
          onClick={() => {
            change('');
            onResend();
          }}
        >
          Renvoyer un code
        </Button>
      </div>
    </form>
  );
}
