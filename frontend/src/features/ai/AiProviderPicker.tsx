/**
 * Choix de l'IA, partagé par l'onboarding (étape « Votre IA ») et les
 * paramètres : IA Hublot incluse (quota quotidien), clé Gemini personnelle
 * (testée par le serveur au moment de l'enregistrement), IA locale réservée
 * à l'application de bureau.
 */
import { useState } from 'react';
import { useAiSettings, useDeleteAiKey, useUpdateAiSettings } from '../../api/ai';
import { isApiError } from '../../api/client';
import { useConfig } from '../../api/system';
import type { AiProvider, AiSettings } from '../../api/types';
import { QuotaIndicator } from '../../components/QuotaIndicator';
import { Button } from '../../design/components/Button';
import { ChoiceCards } from '../../design/components/Choices';
import { Field, FormAlert } from '../../design/components/Field';
import { ExternalIcon } from '../../design/components/icons';
import { PasswordInput } from '../../design/components/PasswordInput';
import { ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { platform } from '../../platform';
import styles from './AiProviderPicker.module.css';

const AI_STUDIO_URL = 'https://aistudio.google.com/app/apikey';

export function AiProviderPicker() {
  const settings = useAiSettings();
  if (settings.isPending) return <LoadingState label="Chargement des réglages IA…" />;
  if (settings.isError)
    return (
      <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
    );
  return <Picker settings={settings.data} />;
}

function Picker({ settings }: { settings: AiSettings }) {
  const { data: config } = useConfig();
  const update = useUpdateAiSettings();
  const removeKey = useDeleteAiKey();
  const toast = useToast();
  const [choice, setChoice] = useState<AiProvider>(settings.provider);
  const [replacing, setReplacing] = useState(false);
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);

  const localEnabled = platform.isDesktop && settings.local_available;
  const quota = config?.ai.daily_quota;

  const choose = (provider: AiProvider) => {
    setChoice(provider);
    setFormError(null);
    // Revenir à l'IA Hublot, ou réactiver une clé déjà enregistrée, est immédiat.
    if (provider === 'hublot' && settings.provider !== 'hublot') {
      update.mutate(
        { provider: 'hublot' },
        {
          onSuccess: () => toast.success('IA Hublot activée.'),
          onError: (e) => setFormError(errorMessage(e)),
        },
      );
    } else if (provider === 'own_key' && settings.has_own_key && settings.provider !== 'own_key') {
      update.mutate(
        { provider: 'own_key' },
        {
          onSuccess: () => toast.success('Votre clé Gemini est utilisée.'),
          onError: (e) => setFormError(errorMessage(e)),
        },
      );
    }
  };

  const saveKey = () => {
    const trimmed = key.trim();
    if (!trimmed) {
      setKeyError('Collez votre clé Gemini.');
      return;
    }
    setKeyError(undefined);
    setFormError(null);
    update.mutate(
      { provider: 'own_key', api_key: trimmed },
      {
        onSuccess: (saved) => {
          setKey('');
          setReplacing(false);
          toast.success(`Clé Gemini vérifiée et enregistrée (…${saved.key_last4 ?? ''}).`);
        },
        onError: (error) => {
          if (isApiError(error, 'AI_KEY_INVALID')) setKeyError(error.message);
          else if (isApiError(error, 'VALIDATION_ERROR') && error.details?.api_key)
            setKeyError(error.details.api_key);
          else setFormError(errorMessage(error));
        },
      },
    );
  };

  const showKeyForm = choice === 'own_key' && (!settings.has_own_key || replacing);

  return (
    <div className={styles.picker}>
      {settings.mock_mode && (
        <p className={styles.notice}>
          Ce serveur tourne en mode démo : les réponses de l'IA sont simulées, mais tout le parcours
          reste utilisable.
        </p>
      )}
      <FormAlert>{formError}</FormAlert>
      <ChoiceCards<AiProvider>
        legend="Choisissez votre IA"
        name="ai_provider"
        value={choice}
        columns={1}
        onChange={choose}
        options={[
          {
            value: 'hublot',
            label: 'IA Hublot',
            badge: 'Incluse',
            description: quota
              ? `Prête à l'emploi : ${quota} requêtes par jour, sans rien configurer.`
              : "Prête à l'emploi, sans rien configurer.",
          },
          {
            value: 'own_key',
            label: 'Ma clé Gemini',
            badge: settings.has_own_key ? `Clé …${settings.key_last4 ?? ''}` : undefined,
            description:
              'Votre propre clé Google, sans quota quotidien. Elle est chiffrée et jamais réaffichée.',
          },
          {
            value: 'local',
            label: 'IA locale',
            badge: localEnabled ? undefined : "Bientôt sur l'app Windows & macOS",
            description: 'Le modèle tourne sur votre ordinateur : rien ne quitte votre machine.',
            disabled: !localEnabled,
          },
        ]}
      />

      {choice === 'own_key' && settings.has_own_key && !replacing && (
        <div className={styles.keyBox}>
          <p>
            Clé enregistrée, se terminant par <strong>{settings.key_last4}</strong>.
          </p>
          <div className={styles.keyActions}>
            <Button variant="secondary" size="sm" onClick={() => setReplacing(true)}>
              Remplacer la clé
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={removeKey.isPending}
              onClick={() =>
                removeKey.mutate(undefined, {
                  onSuccess: () => {
                    setChoice('hublot');
                    toast.success("Clé supprimée : l'IA Hublot est de nouveau utilisée.");
                  },
                  onError: (e) => setFormError(errorMessage(e)),
                })
              }
            >
              Supprimer la clé
            </Button>
          </div>
        </div>
      )}

      {showKeyForm && (
        <div className={styles.keyBox}>
          <Field
            label="Votre clé Gemini"
            hint={
              <>
                Créez-la gratuitement dans{' '}
                <a
                  href={AI_STUDIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.external}
                >
                  Google AI Studio
                  <ExternalIcon size={14} />
                  <span className="visually-hidden"> (nouvel onglet)</span>
                </a>
                . Hublot la teste avant de l'enregistrer.
              </>
            }
            error={keyError}
          >
            {(c) => (
              <PasswordInput
                {...c}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="AIza…"
              />
            )}
          </Field>
          <div className={styles.keyActions}>
            <Button size="sm" loading={update.isPending} onClick={saveKey}>
              Tester et enregistrer la clé
            </Button>
            {replacing && (
              <Button variant="ghost" size="sm" onClick={() => setReplacing(false)}>
                Annuler
              </Button>
            )}
          </div>
        </div>
      )}

      <QuotaIndicator />
    </div>
  );
}
