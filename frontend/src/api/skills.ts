/**
 * Suivi des compétences : ce que les annonces demandent, ce que la personne a
 * déjà, et le statut qu'elle choisit.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { Skill, SkillCreate, SkillPatch, SkillsOverview } from './types';

export function useSkills() {
  return useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => api.get<SkillsOverview>('/skills', { signal }),
  });
}

/** Le suivi change, et avec lui le profil, les certifications et les priorités. */
function useInvalidateSkills() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
    void queryClient.invalidateQueries({ queryKey: queryKeys.profile });
    void queryClient.invalidateQueries({ queryKey: queryKeys.certifications });
    void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
  };
}

export function useAddSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (input: SkillCreate) => api.post<Skill>('/skills', input),
    onSuccess: invalidate,
  });
}

export function useUpdateSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: ({ key, patch }: { key: string; patch: SkillPatch }) =>
      api.patch<Skill>(`/skills/${encodeURIComponent(key)}`, patch),
    onSuccess: invalidate,
  });
}

/** Rend le statut automatique (et oublie le plan). */
export function useResetSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (key: string) => api.delete(`/skills/${encodeURIComponent(key)}`),
    onSuccess: invalidate,
  });
}
