/**
 * Suivi des compétences : ce que les annonces demandent, ce que la personne a
 * déjà, le statut qu'elle choisit et son plan d'apprentissage.
 */
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { OPEN_STATUSES } from '../lib/enums';
import { api, download } from './client';
import { queryKeys } from './keys';
import type {
  Application,
  Paginated,
  Skill,
  SkillCreate,
  SkillImportance,
  SkillPatch,
  SkillsOverview,
} from './types';

export function useSkills() {
  return useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => api.get<SkillsOverview>('/skills', { signal }),
  });
}

/** Fichier Excel des compétences et des candidatures, à montrer à un conseiller. */
export function useExportSkills() {
  return useMutation({
    mutationFn: () => download('/skills/export', 'hublot-competences.xlsx'),
  });
}

/** Annonce qui demande une compétence. */
export type AskingOffer = Pick<Application, 'id' | 'company' | 'job_title'> & {
  importance: SkillImportance;
};

/** Candidatures en cours dont l'annonce demande la compétence. */
export function useAskingOffers(key: string) {
  return useQuery({
    queryKey: queryKeys.applications.asking(key),
    queryFn: async ({ signal }): Promise<AskingOffer[]> => {
      const { items } = await api.get<Paginated<Application>>('/applications', {
        signal,
        query: { skill: key, status: OPEN_STATUSES.join(','), limit: 200 },
      });
      return items.flatMap(({ id, company, job_title, match_analysis }) => {
        const asked = match_analysis?.skills.find((skill) => skill.key === key);
        return asked ? [{ id, company, job_title, importance: asked.importance }] : [];
      });
    },
  });
}

/** Le suivi change, et avec lui le profil, les certifications et les priorités. */
function useInvalidateSkills() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
    // Une compétence acquise a rejoint le profil. Une copie gardée en cache
    // servirait de point de départ au formulaire du profil, et l'effacerait.
    queryClient.removeQueries({ queryKey: queryKeys.profile, type: 'inactive' });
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

interface UpdateVariables {
  key: string;
  patch: SkillPatch;
}

function patched(skill: Skill, { status, steps_done }: SkillPatch): Skill {
  const plan = skill.plan && {
    ...skill.plan,
    steps: skill.plan.steps.map((step, i) => ({ ...step, done: steps_done?.[i] ?? step.done })),
  };
  return { ...skill, status: status ?? skill.status, tracked: true, plan };
}

const UPDATE = ['skills', 'update'] as const;

export function useUpdateSkill() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationKey: UPDATE,
    // Deux cases cochées à la suite partent l'une après l'autre.
    scope: { id: 'skills' },
    mutationFn: ({ key, patch }: UpdateVariables) =>
      api.patch<Skill>(`/skills/${encodeURIComponent(key)}`, patch),
    // Mise à jour optimiste : la case se coche tout de suite, sans même attendre
    // la fin d'une relecture en cours.
    onMutate: ({ key, patch }) => {
      void queryClient.cancelQueries({ queryKey: queryKeys.skills });
      const previous = queryClient.getQueryData<SkillsOverview>(queryKeys.skills);
      if (previous) {
        queryClient.setQueryData<SkillsOverview>(queryKeys.skills, {
          ...previous,
          items: previous.items.map((skill) => (skill.key === key ? patched(skill, patch) : skill)),
        });
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.skills, context.previous);
    },
    // Tant qu'une autre case est en route, relire le suivi la décocherait.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: UPDATE }) === 1) invalidate();
    },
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

const WRITE_PLAN = ['skills', 'plan'] as const;

/** Fait écrire le plan d'apprentissage par l'IA, à la place du précédent. */
export function useWritePlan() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationKey: WRITE_PLAN,
    mutationFn: (key: string) => api.post<Skill>(`/skills/${encodeURIComponent(key)}/plan`),
    onSuccess: (written) => {
      queryClient.setQueryData<SkillsOverview>(
        queryKeys.skills,
        (overview) =>
          overview && {
            ...overview,
            items: overview.items.map((skill) => (skill.key === written.key ? written : skill)),
          },
      );
      invalidate();
    },
  });
}

/**
 * Dernier plan demandé pour cette compétence : il continue de s'écrire quand on
 * change de page. `undefined` si aucun n'a été demandé récemment.
 */
export function useLastPlan(key: string) {
  return useMutationState({
    filters: { mutationKey: WRITE_PLAN, predicate: ({ state }) => state.variables === key },
    select: ({ state }) => ({ status: state.status, error: state.error }),
  }).at(-1);
}
