/**
 * La clé d'accès d'un agent qui ne sait pas ouvrir la page d'accord : la demander,
 * puis la copier. Le serveur ne la montre qu'une fois, et cette page aussi.
 */
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { IssuedKey } from '../../api/types';
import { Button } from '../../design/components/Button';
import { CopyText } from '../../design/components/CopyText';
import { Field, TextInput } from '../../design/components/Field';
import { Step, Steps } from '../../design/components/Steps';
import { frenchSpacing, ofFr } from '../../lib/typography';
import settings from '../settings/Settings.module.css';
import styles from './Agents.module.css';
import { museMessage } from './connections';

export const NAME_MAX = 40;

interface KeyFormProps {
  creating: boolean;
  error?: string;
  onCreate: (name: string) => void;
  onCancel: () => void;
}

export function KeyForm({ creating, error, onCreate, onCancel }: KeyFormProps) {
  const [name, setName] = useState('');
  const [missing, setMissing] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    setMissing(trimmed === '');
    if (trimmed) onCreate(trimmed);
  };

  return (
    <form className={styles.key} onSubmit={submit} noValidate>
      <h3 className={settings.subTitle}>Créer une clé d'accès</h3>
      <p>
        Pour un agent qui n'ouvre pas la page d'accord. Il pourra lire vos offres et vous laisser
        des mots. Le reste s'ouvre ensuite sur sa carte, si vous le voulez. Une clé par agent, que
        vous coupez quand vous voulez.
      </p>
      <Field
        label="Le nom de l'agent"
        className={styles.field}
        error={missing ? 'Donnez un nom à cet agent.' : error}
      >
        {(c) => (
          <TextInput
            {...c}
            value={name}
            maxLength={NAME_MAX}
            autoComplete="off"
            autoFocus
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <div className={styles.actions}>
        <Button type="submit" size="sm" loading={creating}>
          Créer la clé
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

interface NewKeyProps {
  issued: IssuedKey;
  serverUrl: string;
  /** La clé est pour Muse : le message qui l'accompagne est prêt. */
  forMuse: boolean;
  onDone: () => void;
}

export function NewKey({ issued, serverUrl, forMuse, onDone }: NewKeyProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const key = <CopyText value={issued.key} what="la clé" />;

  return (
    <div className={styles.key}>
      <h3 ref={heading} tabIndex={-1} className={settings.subTitle}>
        {forMuse ? 'Tout est prêt pour Muse' : `Voici la clé ${ofFr(issued.agent.name)}`}
      </h3>
      {forMuse ? (
        <Steps label="Relier Muse">
          <Step number={1} state="current" title="Envoyez-lui ce message">
            <p>Dans une nouvelle conversation avec Muse.</p>
            <CopyText value={frenchSpacing(museMessage(serverUrl))} what="le message" />
          </Step>
          <Step number={2} state="todo" title="Donnez-lui la clé quand il la demande">
            <p>
              Dans son champ sécurisé, pas dans la conversation : elle vaut un mot de passe.
              Copiez-la avant de quitter cette page, Hublot ne la montrera plus.
            </p>
            {key}
          </Step>
        </Steps>
      ) : (
        <>
          <p>
            Copiez-la maintenant : Hublot ne la montrera plus. Elle vaut un mot de passe, donc
            donnez-la dans les réglages de votre agent, pas dans une conversation.
          </p>
          {key}
          <p>Votre agent a aussi besoin de l'adresse de votre Hublot.</p>
          <CopyText value={serverUrl} what="l'adresse" />
        </>
      )}
      <Button variant="secondary" size="sm" onClick={onDone}>
        C'est fait
      </Button>
    </div>
  );
}
