/**
 * Connexion par e-mail et mot de passe (`POST /api/auth/login`). Après
 * succès, retour à la page demandée avant la connexion (`?next=`).
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useLogin } from '../../api/auth';
import { Button } from '../../design/components/Button';
import { Field, FormAlert, TextInput } from '../../design/components/Field';
import { PasswordInput } from '../../design/components/PasswordInput';
import { applyServerErrors } from '../../lib/forms';
import { safeNext } from '../../lib/navigation';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './authForm.module.css';
import { AuthLayout } from './AuthLayout';
import { LinkedinButton } from './LinkedinButton';

const schema = z.object({
  email: z.email('Adresse e-mail invalide.'),
  password: z.string().min(1, 'Saisissez votre mot de passe.'),
});

type LoginValues = z.infer<typeof schema>;

/** Identifiants du compte de démonstration des mocks MSW. */
const DEMO = { email: 'alex@example.com', password: 'hublot-demo' };

export function LoginPage() {
  useDocumentTitle('Connexion');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const login = useLogin();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const user = await login.mutateAsync(values);
      await navigate(user.onboarding_completed ? safeNext(params.get('next')) : '/onboarding', {
        replace: true,
      });
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['email', 'password']));
    }
  });

  return (
    <AuthLayout
      title="Bon retour."
      intro="Connectez-vous pour retrouver vos candidatures, vos entraînements et votre journal de bord."
      footer={
        <p>
          Pas encore de compte ? <Link to="/register">Créer un compte</Link>
        </p>
      }
    >
      {import.meta.env.VITE_USE_MOCKS === 'true' && (
        <div className={styles.demo}>
          <p>
            API simulée : le compte de démonstration <strong>{DEMO.email}</strong> (mot de passe{' '}
            <strong>{DEMO.password}</strong>) contient déjà des données.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setValue('email', DEMO.email);
              setValue('password', DEMO.password);
            }}
          >
            Remplir avec le compte de démonstration
          </Button>
        </div>
      )}
      <LinkedinButton />
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormAlert>{formError}</FormAlert>
        <Field label="Adresse e-mail" error={errors.email?.message}>
          {(control) => (
            <TextInput {...control} {...register('email')} type="email" autoComplete="email" />
          )}
        </Field>
        <Field label="Mot de passe" error={errors.password?.message}>
          {(control) => (
            <PasswordInput {...control} {...register('password')} autoComplete="current-password" />
          )}
        </Field>
        <Button type="submit" size="lg" loading={login.isPending} className={styles.submit}>
          Se connecter
        </Button>
      </form>
    </AuthLayout>
  );
}
