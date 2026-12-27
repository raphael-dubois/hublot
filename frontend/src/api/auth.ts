/**
 * Authentification : session courante, inscription, connexion, déconnexion,
 * mot de passe et liaison LinkedIn.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rememberedDevice, unsubscribePhone } from '../lib/phone';
import { api, isApiError } from './client';
import { queryKeys } from './keys';
import type { LoginInput, PasswordChangeInput, RegisterInput, User } from './types';

/** Utilisateur connecté, ou `null` sans session (le 401 est ici un cas normal). */
export async function fetchMe(signal?: AbortSignal): Promise<User | null> {
  try {
    return await api.get<User>('/auth/me', { signal, skipSessionGuard: true });
  } catch (error) {
    if (isApiError(error, 'UNAUTHENTICATED')) return null;
    throw error;
  }
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: 5 * 60_000,
  });
}

/** Après une connexion, on repart d'un cache vide pour ne rien mélanger entre comptes. */
function useSessionStart() {
  const queryClient = useQueryClient();
  return (user: User) => {
    queryClient.removeQueries();
    queryClient.setQueryData(queryKeys.me, user);
  };
}

export function useRegister() {
  const start = useSessionStart();
  return useMutation({
    mutationFn: (input: RegisterInput) =>
      api.post<User>('/auth/register', input, { skipSessionGuard: true }),
    onSuccess: start,
  });
}

export function useLogin() {
  const start = useSessionStart();
  return useMutation({
    mutationFn: (input: LoginInput) =>
      api.post<User>('/auth/login', input, { skipSessionGuard: true }),
    onSuccess: start,
  });
}

/** Ce téléphone n'affichera plus les alertes du compte. Un raté n'empêche pas de sortir. */
async function leavePhone(): Promise<void> {
  const device = rememberedDevice();
  if (!device) return;
  const skipSessionGuard = true;
  await Promise.allSettled([
    api.delete(`/alerts/devices/${device}`, undefined, { skipSessionGuard }),
    unsubscribePhone(),
  ]);
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await leavePhone();
      await api.post<void>('/auth/logout', undefined, { skipSessionGuard: true });
    },
    onSettled: () => {
      queryClient.removeQueries();
      queryClient.setQueryData(queryKeys.me, null);
    },
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    // Un mot de passe actuel erroné ne doit pas fermer la session : l'erreur s'affiche sous le champ.
    mutationFn: (input: PasswordChangeInput) =>
      api.post<void>('/auth/password', input, { skipSessionGuard: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
  });
}

export function useUnlinkLinkedin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>('/auth/linkedin'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
  });
}

/** URL de démarrage LinkedIn : navigation complète, jamais un `fetch`. */
export function linkedinStartUrl(mode: 'login' | 'link'): string {
  return `/api/auth/linkedin/start?mode=${mode}`;
}
