/**
 * Section « Compte » des paramètres : nom affiché, mot de passe (ou sa
 * création pour un compte ouvert avec LinkedIn) et liaison LinkedIn quand
 * le serveur l'autorise.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { linkedinStartUrl, useChangePassword, useUnlinkLinkedin } from '../../api/auth';
import { isApiError } from '../../api/client';
import { useUpdateAccount } from '../../api/profile';
import { useConfig } from '../../api/system';
import type { User } from '../../api/types';
import { Button } from '../../design/components/Button';
import buttonStyles from '../../design/components/Button.module.css';
import { Field, FormAlert, TextInput } from '../../design/components/Field';
import { PasswordInput } from '../../design/components/PasswordInput';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { applyServerErrors } from '../../lib/forms';
import styles from './Settings.module.css';

const nameSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, 'Indiquez votre prénom et votre nom.')
    .max(80, '80 caractères au maximum.'),
});

const passwordSchema = z
  .object({
    current_password: z.string(),
    new_password: z.string().min(10, 'Le mot de passe doit contenir au moins 10 caractères.'),
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, {
    path: ['confirm'],
    message: 'Les deux mots de passe sont différents.',
  });

export function AccountSection({ user }: { user: User }) {
  const { data: config } = useConfig();
  return (
    <div className={styles.stack}>
      <NameForm user={user} />
      <PasswordForm user={user} />
      {config?.linkedin_enabled && <LinkedinBlock user={user} />}
    </div>
  );
}

function NameForm({ user }: { user: User }) {
  const update = useUpdateAccount();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
    reset,
  } = useForm<z.infer<typeof nameSchema>>({
    resolver: zodResolver(nameSchema),
    defaultValues: { display_name: user.display_name },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = await update.mutateAsync({ display_name: values.display_name.trim() });
      reset({ display_name: saved.display_name });
      toast.success('Nom enregistré.');
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['display_name']));
    }
  });

  return (
    <form
      className={styles.subForm}
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="account-name-title"
    >
      <h3 id="account-name-title" className={styles.subTitle}>
        Votre nom
      </h3>
      <FormAlert>{formError}</FormAlert>
      <div className={styles.inline}>
        <Field
          label="Prénom et nom"
          hint={`Adresse de connexion : ${user.email}`}
          error={errors.display_name?.message}
        >
          {(c) => <TextInput {...c} {...register('display_name')} autoComplete="name" />}
        </Field>
        <Button type="submit" variant="secondary" loading={update.isPending} disabled={!isDirty}>
          Enregistrer le nom
        </Button>
      </div>
    </form>
  );
}

function PasswordForm({ user }: { user: User }) {
  const change = useChangePassword();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    if (user.has_password && !values.current_password) {
      setError(
        'current_password',
        { type: 'required', message: 'Saisissez votre mot de passe actuel.' },
        { shouldFocus: true },
      );
      return;
    }
    try {
      await change.mutateAsync({
        current_password: user.has_password ? values.current_password : null,
        new_password: values.new_password,
      });
      reset();
      toast.success(user.has_password ? 'Mot de passe modifié.' : 'Mot de passe défini.');
    } catch (error) {
      if (isApiError(error, 'UNAUTHENTICATED')) {
        setError(
          'current_password',
          { type: 'server', message: error.message },
          { shouldFocus: true },
        );
        return;
      }
      setFormError(applyServerErrors(error, setError, ['current_password', 'new_password']));
    }
  });

  return (
    <form
      className={styles.subForm}
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="account-password-title"
    >
      <h3 id="account-password-title" className={styles.subTitle}>
        {user.has_password ? 'Mot de passe' : 'Définir un mot de passe'}
      </h3>
      {!user.has_password && (
        <p className={styles.sectionIntro}>
          Vous vous connectez avec LinkedIn. Un mot de passe vous permettra aussi de vous connecter
          avec votre e-mail.
        </p>
      )}
      <FormAlert>{formError}</FormAlert>
      <div className={styles.grid2}>
        {user.has_password && (
          <Field label="Mot de passe actuel" error={errors.current_password?.message}>
            {(c) => (
              <PasswordInput
                {...c}
                {...register('current_password')}
                autoComplete="current-password"
              />
            )}
          </Field>
        )}
        <Field
          label="Nouveau mot de passe"
          hint="10 caractères minimum."
          error={errors.new_password?.message}
        >
          {(c) => (
            <PasswordInput {...c} {...register('new_password')} autoComplete="new-password" />
          )}
        </Field>
        <Field label="Confirmez le nouveau mot de passe" error={errors.confirm?.message}>
          {(c) => <PasswordInput {...c} {...register('confirm')} autoComplete="new-password" />}
        </Field>
      </div>
      <div>
        <Button type="submit" variant="secondary" loading={change.isPending}>
          {user.has_password ? 'Modifier le mot de passe' : 'Définir le mot de passe'}
        </Button>
      </div>
    </form>
  );
}

function LinkedinBlock({ user }: { user: User }) {
  const unlink = useUnlinkLinkedin();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  return (
    <section className={styles.subForm} aria-labelledby="account-linkedin-title">
      <h3 id="account-linkedin-title" className={styles.subTitle}>
        LinkedIn
      </h3>
      <FormAlert>{error}</FormAlert>
      {user.linkedin_connected ? (
        <>
          <p>Votre compte LinkedIn est connecté : vous pouvez l'utiliser pour vous connecter.</p>
          <div>
            <Button
              variant="secondary"
              loading={unlink.isPending}
              onClick={() => {
                setError(null);
                unlink.mutate(undefined, {
                  onSuccess: () => toast.success('Compte LinkedIn délié.'),
                  onError: (e) => setError(errorMessage(e)),
                });
              }}
            >
              Délier LinkedIn
            </Button>
          </div>
        </>
      ) : (
        <>
          <p>
            Connectez votre compte LinkedIn pour vous connecter en un clic. Hublot ne lit que votre
            nom, votre photo et votre e-mail.
          </p>
          <div>
            {/* Navigation complète (pas de fetch) : le serveur redirige vers LinkedIn. */}
            <a
              className={buttonStyles.button}
              data-variant="secondary"
              data-size="md"
              href={linkedinStartUrl('link')}
            >
              Connecter LinkedIn
            </a>
          </div>
        </>
      )}
    </section>
  );
}
