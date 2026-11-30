/**
 * Inscription (`POST /api/auth/register`), puis onboarding. Règles du
 * contrat : e-mail valide, mot de passe d'au moins 10 caractères, nom de
 * 1 à 80 caractères.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { useRegister } from '../../api/auth';
import { isApiError } from '../../api/client';
import { Button } from '../../design/components/Button';
import { Field, FormAlert, TextInput } from '../../design/components/Field';
import { PasswordInput } from '../../design/components/PasswordInput';
import { applyServerErrors } from '../../lib/forms';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './authForm.module.css';
import { AuthLayout } from './AuthLayout';
import { LinkedinButton } from './LinkedinButton';

const schema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, 'Indiquez votre prénom et votre nom.')
    .max(80, '80 caractères au maximum.'),
  email: z.email('Adresse e-mail invalide.'),
  password: z.string().min(10, 'Le mot de passe doit contenir au moins 10 caractères.'),
});

type RegisterValues = z.infer<typeof schema>;

export function RegisterPage() {
  useDocumentTitle('Inscription');
  const navigate = useNavigate();
  const registerUser = useRegister();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(schema),
    defaultValues: { display_name: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await registerUser.mutateAsync(values);
      await navigate('/onboarding', { replace: true });
    } catch (error) {
      if (isApiError(error, 'CONFLICT')) {
        setError('email', { type: 'server', message: error.message }, { shouldFocus: true });
        return;
      }
      setFormError(applyServerErrors(error, setError, ['display_name', 'email', 'password']));
    }
  });

  return (
    <AuthLayout
      title="Créez votre compte."
      intro="Une minute pour commencer. Vous pourrez tout modifier ensuite."
      footer={
        <p>
          Déjà un compte ? <Link to="/login">Se connecter</Link>
        </p>
      }
    >
      <LinkedinButton />
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormAlert>{formError}</FormAlert>
        <Field
          label="Prénom et nom"
          hint="Hublot vous appellera par votre prénom."
          error={errors.display_name?.message}
        >
          {(control) => (
            <TextInput {...control} {...register('display_name')} autoComplete="name" />
          )}
        </Field>
        <Field label="Adresse e-mail" error={errors.email?.message}>
          {(control) => (
            <TextInput {...control} {...register('email')} type="email" autoComplete="email" />
          )}
        </Field>
        <Field label="Mot de passe" hint="10 caractères minimum." error={errors.password?.message}>
          {(control) => (
            <PasswordInput {...control} {...register('password')} autoComplete="new-password" />
          )}
        </Field>
        <Button type="submit" size="lg" loading={registerUser.isPending} className={styles.submit}>
          Créer mon compte
        </Button>
      </form>
    </AuthLayout>
  );
}
