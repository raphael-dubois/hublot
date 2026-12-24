/**
 * Profil, compte et onboarding.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { AccountPatch, Profile, ProfileDraft, ProfileInput, User } from './types';

export function useProfile() {
  return useQuery({
    queryKey: queryKeys.profile,
    queryFn: ({ signal }) => api.get<Profile>('/profile', { signal }),
  });
}

/** `PUT /api/profile` : remplacement complet du profil. */
export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ProfileInput) => api.put<Profile>('/profile', input),
    onSuccess: (profile) => {
      queryClient.setQueryData(queryKeys.profile, profile);
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      // Le suivi des compétences part du profil.
      void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
      void queryClient.invalidateQueries({ queryKey: queryKeys.certifications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
    },
  });
}

/**
 * `POST /api/profile/import` : un profil proposé d'après un CV en PDF. Rien
 * n'est enregistré, et interrompre la requête arrête aussi la lecture.
 */
export function importCv(file: File, signal?: AbortSignal): Promise<ProfileDraft> {
  const form = new FormData();
  form.append('file', file);
  return api.postForm<ProfileDraft>('/profile/import', form, { signal });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: AccountPatch) => api.patch<User>('/account', patch),
    onSuccess: (user) => queryClient.setQueryData(queryKeys.me, user),
  });
}

export function useCompleteOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<User>('/onboarding/complete'),
    onSuccess: (user) => queryClient.setQueryData(queryKeys.me, user),
  });
}

/** Profil vide, conforme aux valeurs par défaut du contrat. */
export function emptyProfileInput(): ProfileInput {
  return {
    situation: 'job_seeking',
    contract_types: [],
    target_role: null,
    experience_level: null,
    location: null,
    skills: [],
    experiences: [],
    education: [],
    summary: null,
    current_job: null,
    interview_language: 'fr',
  };
}

/** Retire `updated_at` pour réutiliser un profil comme corps de `PUT`. */
export function toProfileInput(profile: Profile): ProfileInput {
  const { updated_at: _ignored, ...input } = profile;
  return input;
}
