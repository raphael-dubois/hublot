/**
 * Guide « Votre clé Gemini », partagé par l'onboarding (étape « Votre IA »)
 * et les paramètres. Hublot n'héberge pas d'IA : chaque personne utilise sa
 * propre clé Gemini, créée gratuitement dans Google AI Studio.
 *
 * Le guide suit un vrai parcours en trois étapes (ouvrir AI Studio, créer la
 * clé, la coller), d'où les étapes numérotées. L'étape en cours porte la
 * lumière Ciré, comme le repère actif de la navigation. Une fois la clé
 * enregistrée, le guide laisse place à un rappel sobre (fin de la clé,
 * remplacer, supprimer). La clé est testée par le serveur avant d'être
 * enregistrée, chiffrée, et n'est jamais réaffichée.
 */
import { type ReactNode, useState } from 'react';
import { useAiSettings, useDeleteAiKey, useUpdateAiSettings } from '../../api/ai';
import { isApiError } from '../../api/client';
import type { AiSettings } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Field, FormAlert } from '../../design/components/Field';
import { CheckIcon, ExternalIcon } from '../../design/components/icons';
import { PasswordInput } from '../../design/components/PasswordInput';
import { ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import styles from './GeminiKeyGuide.module.css';

export const AI_STUDIO_URL = 'https://aistudio.google.com/app/apikey';
const GEMINI_TERMS_URL = 'https://ai.google.dev/gemini-api/terms';

type StepState = 'done' | 'current' | 'todo';

export function GeminiKeyGuide() {
  const settings = useAiSettings();
  if (settings.isPending) return <LoadingState label="Chargement de votre clé Gemini…" />;
  if (settings.isError)
    return (
      <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
    );
  return <KeySetup settings={settings.data} />;
}

function KeySetup({ settings }: { settings: AiSettings }) {
  const [replacing, setReplacing] = useState(false);
  const removeKey = useDeleteAiKey();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);

  const remove = () =>
    removeKey.mutate(undefined, {
      onSuccess: () => toast.success('Clé supprimée. Ajoutez-en une pour utiliser Hublot AI.'),
      onError: (e) => setFormError(errorMessage(e)),
    });

  return (
    <div className={styles.setup}>
      {settings.mock_mode && (
        <p className={styles.notice}>
          Mode démo : les réponses de Hublot AI sont simulées tant que vous n'avez pas ajouté votre
          clé.
        </p>
      )}
      <FormAlert>{formError}</FormAlert>

      {settings.has_own_key && !replacing ? (
        <div className={styles.saved}>
          <p className={styles.savedText}>
            <span className={styles.savedMark} aria-hidden="true">
              <CheckIcon size={14} />
            </span>
            <span>
              Votre clé Gemini est enregistrée. Elle se termine par{' '}
              <strong className={styles.last4}>{settings.key_last4}</strong>.
            </span>
          </p>
          <div className={styles.actions}>
            <Button variant="secondary" size="sm" onClick={() => setReplacing(true)}>
              Remplacer ma clé
            </Button>
            <Button variant="ghost" size="sm" loading={removeKey.isPending} onClick={remove}>
              Supprimer ma clé
            </Button>
          </div>
        </div>
      ) : (
        <Steps
          replacing={replacing}
          onSaved={() => setReplacing(false)}
          onCancel={replacing ? () => setReplacing(false) : undefined}
        />
      )}

      <p className={styles.footnote}>
        Avec l'offre gratuite de Google, vos échanges avec l'IA peuvent servir à améliorer ses
        produits (
        <a href={GEMINI_TERMS_URL} target="_blank" rel="noopener noreferrer">
          conditions de l'API Gemini
          <span className="visually-hidden"> (nouvel onglet)</span>
        </a>
        ). Vos notes privées ne sont jamais envoyées à l'IA.
      </p>
    </div>
  );
}

interface StepsProps {
  replacing: boolean;
  onSaved: () => void;
  onCancel?: () => void;
}

function Steps({ replacing, onSaved, onCancel }: StepsProps) {
  const update = useUpdateAiSettings();
  const toast = useToast();
  const [opened, setOpened] = useState(false);
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState<string | undefined>(undefined);

  const pasted = key.trim().length > 0;
  // L'étape en cours avance avec ce que la personne a fait : ouvrir AI Studio,
  // puis coller une clé. Coller une clé déjà créée passe directement à la fin.
  const current = pasted ? 3 : opened ? 2 : 1;
  const stateOf = (step: number): StepState =>
    step < current ? 'done' : step === current ? 'current' : 'todo';

  const save = () => {
    const trimmed = key.trim();
    if (!trimmed) {
      setKeyError('Collez votre clé Gemini.');
      return;
    }
    setKeyError(undefined);
    update.mutate(
      { provider: 'own_key', api_key: trimmed },
      {
        onSuccess: (saved) => {
          setKey('');
          onSaved();
          toast.success(`Clé Gemini ajoutée (…${saved.key_last4 ?? ''}).`);
        },
        onError: (error) => {
          if (isApiError(error, 'AI_KEY_INVALID')) setKeyError(error.message);
          else if (isApiError(error, 'VALIDATION_ERROR') && error.details?.api_key)
            setKeyError(error.details.api_key);
          else setKeyError(errorMessage(error));
        },
      },
    );
  };

  return (
    <ol className={styles.steps} aria-label="Créer et ajouter votre clé Gemini">
      <Step number={1} state={stateOf(1)} title="Ouvrez Google AI Studio">
        <p>Connectez-vous avec votre compte Google. C'est gratuit, sans carte bancaire.</p>
        <a
          href={AI_STUDIO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.studioLink}
          onClick={() => setOpened(true)}
        >
          Ouvrir Google AI Studio
          <ExternalIcon size={16} />
          <span className="visually-hidden"> (nouvel onglet)</span>
        </a>
      </Step>

      <Step number={2} state={stateOf(2)} title="Créez votre clé">
        <p>
          Choisissez <span lang="en">« Create API key »</span>, puis copiez la clé qui s'affiche.
          Elle commence par <span className={styles.prefix}>AIza</span>.
        </p>
      </Step>

      <Step number={3} state={stateOf(3)} title="Collez-la ici">
        <Field
          label={replacing ? 'Votre nouvelle clé Gemini' : 'Votre clé Gemini'}
          hint="Hublot la teste auprès de Google avant de l'enregistrer. Elle est chiffrée et ne sera plus jamais affichée."
          error={keyError}
        >
          {(c) => (
            <PasswordInput
              {...c}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => {
                // Dans l'onboarding, Entrée validerait toute l'étape : ici,
                // elle teste la clé.
                if (event.key === 'Enter') {
                  event.preventDefault();
                  save();
                }
              }}
              autoComplete="off"
              spellCheck={false}
              placeholder="AIza…"
            />
          )}
        </Field>
        <div className={styles.actions}>
          <Button size="sm" loading={update.isPending} onClick={save}>
            {update.isPending ? 'Test de la clé…' : 'Ajouter ma clé Gemini'}
          </Button>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Annuler
            </Button>
          )}
        </div>
      </Step>
    </ol>
  );
}

interface StepProps {
  number: number;
  state: StepState;
  title: string;
  children: ReactNode;
}

function Step({ number, state, title, children }: StepProps) {
  return (
    <li
      className={styles.step}
      data-state={state}
      aria-current={state === 'current' ? 'step' : undefined}
    >
      <span className={styles.marker} aria-hidden="true">
        {state === 'done' ? <CheckIcon size={14} /> : number}
      </span>
      <div className={styles.body}>
        <p className={styles.title}>
          {title}
          {state === 'done' && <span className="visually-hidden"> (fait)</span>}
        </p>
        {children}
      </div>
    </li>
  );
}
