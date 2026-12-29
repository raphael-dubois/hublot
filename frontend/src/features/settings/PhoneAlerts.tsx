/**
 * Alertes sur le téléphone : les appareils inscrits, et de quoi ajouter celui-ci.
 *
 * Hublot ne propose rien sur un ordinateur : il dit d'ouvrir cette page sur le
 * téléphone. Quand quelque chose manque (Hublot sur l'écran d'accueil d'un iPhone, un
 * accord refusé), une phrase dit quoi faire.
 */
import { useEffect, useReducer, useRef } from 'react';
import { useAddPhone, useRemoveDevice } from '../../api/alerts';
import { isApiError } from '../../api/client';
import type { AlertDevice, AlertSettings } from '../../api/types';
import { Button } from '../../design/components/Button';
import { FormAlert } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { useToast } from '../../design/components/toastContext';
import { formatDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { NoPermissionError, type PhoneState, phoneState, rememberedDevice } from '../../lib/phone';
import styles from './Alerts.module.css';
import settingsStyles from './Settings.module.css';

export function PhoneAlerts({ push }: { push: AlertSettings['push'] }) {
  const add = useAddPhone();
  const remove = useRemoveDevice();
  const toast = useToast();
  const title = useRef<HTMLHeadingElement>(null);
  const here = rememberedDevice();

  // Le bouton touché s'en va avec ce qu'il a changé : le focus revient au titre.
  const done = (message: string) => {
    toast.success(message);
    title.current?.focus();
  };

  return (
    <div className={styles.phones}>
      <div className={settingsStyles.subTitleRow}>
        <h3 ref={title} tabIndex={-1} className={settingsStyles.subTitle}>
          Sur votre téléphone
        </h3>
        <InfoTip label="Les alertes sur le téléphone">
          Une notification arrive dans la minute, même quand Hublot est fermé. Elle est chiffrée :
          Google, Apple ou Mozilla la transportent sans pouvoir la lire.
        </InfoTip>
      </div>
      {push.devices.length > 0 && (
        <ul className={styles.devices}>
          {push.devices.map((device) => (
            <Phone
              key={device.id}
              device={device}
              here={device.id === here}
              removing={remove.isPending && remove.variables === device.id}
              onRemove={() =>
                remove.mutate(device.id, {
                  onSuccess: () => done(`${device.label} ne recevra plus rien.`),
                  onError: (error) => toast.error(errorMessage(error)),
                })
              }
            />
          ))}
        </ul>
      )}
      {!push.devices.some((device) => device.id === here) && (
        <AddPhone
          error={add.error}
          adding={add.isPending}
          onAdd={() =>
            add.mutate(push.public_key, {
              onSuccess: () => done('Ce téléphone recevra vos alertes.'),
            })
          }
        />
      )}
    </div>
  );
}

interface PhoneProps {
  device: AlertDevice;
  /** Vrai pour le téléphone que la personne a en main. */
  here: boolean;
  removing: boolean;
  onRemove: () => void;
}

function Phone({ device, here, removing, onRemove }: PhoneProps) {
  return (
    <li className={styles.device}>
      <p>
        <strong>{device.label}</strong>
        <span className={styles.since}>
          {here ? 'Ce téléphone' : `Depuis le ${formatDate(device.created_at)}`}
        </span>
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Retirer ${device.label}`}
        loading={removing}
        onClick={onRemove}
      >
        Retirer
      </Button>
    </li>
  );
}

interface AddPhoneProps {
  error: Error | null;
  adding: boolean;
  onAdd: () => void;
}

function AddPhone({ error, adding, onAdd }: AddPhoneProps) {
  switch (usePhoneState(adding)) {
    case 'computer':
      return <p className={styles.advice}>Ouvrez cette page sur votre téléphone pour l'ajouter.</p>;
    case 'install':
      return (
        <div className={styles.advice}>
          <p>Posez d'abord Hublot sur votre écran d'accueil.</p>
          <ol className={styles.steps}>
            <li>Touchez Partager, puis « Sur l'écran d'accueil ».</li>
            <li>Ouvrez Hublot depuis son icône, et revenez ici.</li>
          </ol>
        </div>
      );
    case 'unsupported':
      return (
        <p className={styles.advice}>
          Ce navigateur ne reçoit pas de notifications. Essayez avec Chrome ou Firefox, à jour.
        </p>
      );
    case 'blocked':
      return (
        <p className={styles.advice} role="status">
          Vous avez bloqué les notifications de Hublot. Autorisez-les dans les réglages de votre
          navigateur, puis revenez ici.
        </p>
      );
    case 'ready':
      return (
        <div className={styles.add}>
          <FormAlert>{error && failureText(error)}</FormAlert>
          <Button variant="secondary" loading={adding} onClick={onAdd}>
            Ajouter ce téléphone
          </Button>
        </div>
      );
  }
}

/**
 * Ce que le téléphone sait faire, relu après chaque essai et quand la personne revient
 * des réglages de son navigateur : elle a pu y changer d'avis.
 */
function usePhoneState(adding: boolean): PhoneState {
  const [, lookAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    document.addEventListener('visibilitychange', lookAgain);
    return () => document.removeEventListener('visibilitychange', lookAgain);
  }, []);
  // Pendant la question du navigateur, le bouton reste en place.
  return adding ? 'ready' : phoneState();
}

function failureText(error: Error): string {
  if (error instanceof NoPermissionError)
    return "Votre navigateur n'a pas eu votre accord. Réessayez, et choisissez « Autoriser ».";
  if (isApiError(error)) return Object.values(error.details ?? {})[0] ?? error.message;
  return "Votre navigateur n'a pas réussi à inscrire ce téléphone. Réessayez dans un instant.";
}
