/**
 * Assistant d'onboarding en 5 étapes (Bienvenue, Votre IA, Parcours, Cap,
 * Récapitulatif), avec progression visible et retour possible. La clé Gemini
 * vient avant le parcours : un CV importé remplit alors les deux étapes suivantes.
 *
 * Un seul formulaire react-hook-form couvre les cinq étapes ; chaque étape
 * valide ses propres champs avant d'avancer. Le brouillon est gardé dans
 * `sessionStorage` : un rechargement ne fait rien perdre. À la fin :
 * `PUT /api/profile`, `PATCH /api/account` si le nom a changé, puis
 * `POST /api/onboarding/complete`, et direction le tableau de bord.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useIsMutating } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, type Path, useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router';
import { useMe } from '../../api/auth';
import { isApiError } from '../../api/client';
import { queryKeys } from '../../api/keys';
import {
  useCompleteOnboarding,
  useProfile,
  useSaveProfile,
  useUpdateAccount,
} from '../../api/profile';
import type { Profile, User } from '../../api/types';
import { FullPageLoader } from '../../components/FullPageLoader';
import { Logo } from '../../components/Logo';
import { Porthole } from '../../components/Porthole';
import { Button } from '../../design/components/Button';
import { FormAlert } from '../../design/components/Field';
import { CheckIcon } from '../../design/components/icons';
import { ErrorState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { firstNameOf } from '../../lib/dates';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { CvImport } from './CvImport';
import styles from './Onboarding.module.css';
import {
  onboardingSchema,
  type OnboardingValues,
  STEP_FIELDS,
  type StepId,
  STEPS,
  stepOfField,
  toFormValues,
  toProfileInput,
} from './schema';
import { placeProfileErrors, profileErrorSummary } from './serverErrors';
import { AiStep } from './steps/AiStep';
import { BackgroundStep } from './steps/BackgroundStep';
import { CapStep } from './steps/CapStep';
import { SummaryStep } from './steps/SummaryStep';
import { WelcomeStep } from './steps/WelcomeStep';

interface Draft {
  values: OnboardingValues;
  step: number;
}

function readDraft(key: string): Draft | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

const HEADINGS: Record<StepId, { title: (name: string) => string; intro: string }> = {
  welcome: {
    title: () => 'Bienvenue sur Hublot.',
    intro:
      'Faisons connaissance : vos réponses personnalisent vos entraînements et votre tableau de bord.',
  },
  cap: {
    title: () => 'Quel est votre cap ?',
    intro: "Le poste que vous visez oriente les questions du recruteur IA et l'analyse des offres.",
  },
  background: {
    title: () => "D'où partez-vous ?",
    intro:
      "Vos expériences et vos compétences nourrissent les analyses d'offres. Tout est facultatif.",
  },
  ai: {
    title: () => 'Ajoutez votre clé Gemini.',
    intro:
      "Gemini, l'IA de Google, lira votre CV et mènera vos entraînements. La clé est gratuite, et peut attendre.",
  },
  summary: {
    title: (name) => `Tout est prêt, ${name}.`,
    intro: 'Vérifiez vos réponses ; vous pourrez les modifier plus tard dans les paramètres.',
  },
};

export function OnboardingPage() {
  useDocumentTitle('Bienvenue');
  const { data: user } = useMe();
  const profile = useProfile();

  if (user?.onboarding_completed) return <Navigate to="/app" replace />;
  if (!user || profile.isPending) return <FullPageLoader />;
  if (profile.isError) {
    return (
      <main className={styles.page}>
        <div className={styles.errorBox}>
          <ErrorState
            message={errorMessage(profile.error)}
            onRetry={() => void profile.refetch()}
          />
        </div>
      </main>
    );
  }
  return <OnboardingWizard user={user} profile={profile.data} />;
}

function OnboardingWizard({ user, profile }: { user: User; profile: Profile }) {
  const navigate = useNavigate();
  const draftKey = `hublot.onboarding.${user.id}`;
  const [initial] = useState<Draft>(
    () => readDraft(draftKey) ?? { values: toFormValues(profile, user), step: 0 },
  );
  const [stepIndex, setStepIndex] = useState(initial.step);
  const [formError, setFormError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const methods = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: initial.values,
    mode: 'onTouched',
  });
  const saveProfile = useSaveProfile();
  const updateAccount = useUpdateAccount();
  const complete = useCompleteOnboarding();
  const saving = saveProfile.isPending || updateAccount.isPending || complete.isPending;
  // Changer d'étape annulerait la lecture du CV : « Continuer » l'attend.
  const readingCv = useIsMutating({ mutationKey: queryKeys.cvImport }) > 0;

  const step = STEPS[stepIndex] ?? STEPS[0]!;
  const heading = HEADINGS[step.id];

  // Brouillon : chaque modification est conservée pour la session.
  const { subscribe, getValues } = methods;
  useEffect(() => {
    const save = (values: OnboardingValues) => {
      try {
        sessionStorage.setItem(draftKey, JSON.stringify({ values, step: stepIndex }));
      } catch {
        // Stockage indisponible : l'assistant fonctionne sans brouillon.
      }
    };
    save(getValues());
    return subscribe({ formState: { values: true }, callback: ({ values }) => save(values) });
  }, [subscribe, getValues, draftKey, stepIndex]);

  // Le focus suit l'étape, pour les lecteurs d'écran et la navigation clavier.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [stepIndex]);

  const goTo = (index: number) => {
    setFormError(null);
    setStepIndex(index);
  };
  const goToStep = (id: StepId) => goTo(STEPS.findIndex((s) => s.id === id));

  const next = async () => {
    const valid = await methods.trigger(STEP_FIELDS[step.id] as Path<OnboardingValues>[], {
      shouldFocus: true,
    });
    if (valid) goTo(stepIndex + 1);
  };

  const finish = async () => {
    setFormError(null);
    const values = methods.getValues();
    try {
      await saveProfile.mutateAsync(toProfileInput(values));
      const name = values.display_name.trim();
      if (name !== user.display_name) await updateAccount.mutateAsync({ display_name: name });
      await complete.mutateAsync();
      sessionStorage.removeItem(draftKey);
      await navigate('/app', { replace: true });
    } catch (error) {
      if (isApiError(error, 'VALIDATION_ERROR') && error.details) {
        const { leftovers, firstKey } = placeProfileErrors(error.details, methods.setError);
        goToStep(stepOfField(firstKey ?? ''));
        setFormError(
          profileErrorSummary(
            'Certaines informations sont à corriger avant de terminer.',
            leftovers,
          ),
        );
        return;
      }
      setFormError(errorMessage(error));
    }
  };

  const name = firstNameOf(methods.getValues('display_name') || user.display_name);
  // Le soleil se lève d'une étape à l'autre.
  const elevation = 0.06 + (stepIndex / (STEPS.length - 1)) * 0.8;

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Logo />
        <p className={styles.counter}>
          Étape {stepIndex + 1} sur {STEPS.length}
        </p>
      </header>

      <div className={styles.layout}>
        <aside className={styles.aside}>
          <div className={styles.asidePorthole}>
            <Porthole hour="morning" sunElevation={elevation} />
          </div>
          <ol className={styles.steps} aria-label="Étapes de l'inscription">
            {STEPS.map((s, i) => {
              const state = i < stepIndex ? 'done' : i === stepIndex ? 'current' : 'todo';
              return (
                <li
                  key={s.id}
                  className={styles.stepItem}
                  data-state={state}
                  aria-current={state === 'current' ? 'step' : undefined}
                >
                  {state === 'done' ? (
                    <button type="button" className={styles.stepButton} onClick={() => goTo(i)}>
                      <span className={styles.stepMark}>
                        <CheckIcon size={14} />
                      </span>
                      {s.label}
                      <span className="visually-hidden"> (terminée, revenir à cette étape)</span>
                    </button>
                  ) : (
                    <span className={styles.stepButton}>
                      <span className={styles.stepMark}>{i + 1}</span>
                      {s.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <div
            className={styles.progress}
            role="progressbar"
            aria-label="Progression de l'inscription"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={stepIndex + 1}
          >
            <span style={{ width: `${((stepIndex + 1) / STEPS.length) * 100}%` }} />
          </div>
        </aside>

        <main className={styles.content}>
          <FormProvider {...methods}>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (step.id === 'summary') void finish();
                else void next();
              }}
            >
              <p className={styles.stepLabel}>{step.label}</p>
              <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
                {heading.title(name)}
              </h1>
              <p className={styles.intro}>{heading.intro}</p>
              <FormAlert>{formError}</FormAlert>

              <div className={styles.stepBody}>
                {step.id === 'welcome' && <WelcomeStep />}
                {step.id === 'ai' && <AiStep />}
                {step.id === 'background' && (
                  <div className={styles.stack}>
                    <CvImport onOpenKey={() => goToStep('ai')} />
                    <BackgroundStep />
                  </div>
                )}
                {step.id === 'cap' && <CapStep />}
                {step.id === 'summary' && <SummaryStep onEdit={goToStep} />}
              </div>

              <div className={styles.actions}>
                {stepIndex > 0 ? (
                  <Button variant="ghost" onClick={() => goTo(stepIndex - 1)} disabled={saving}>
                    Retour
                  </Button>
                ) : (
                  <span />
                )}
                <Button type="submit" size="lg" loading={saving} disabled={readingCv}>
                  {step.id === 'summary' ? 'Ouvrir mon tableau de bord' : 'Continuer'}
                </Button>
              </div>
            </form>
          </FormProvider>
        </main>
      </div>
    </div>
  );
}
