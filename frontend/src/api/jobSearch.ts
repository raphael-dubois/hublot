/**
 * Recherche d'offres d'emploi : les offres gardées par Hublot, une nouvelle
 * recherche, et ce que la personne fait de chaque offre.
 */
import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateApplications } from './applications';
import { api } from './client';
import { queryKeys } from './keys';
import type { Application, JobCriteria, JobOffer, JobOfferDetail, JobSearch } from './types';

export function useJobSearch() {
  return useQuery({
    queryKey: queryKeys.jobSearch,
    queryFn: ({ signal }) => api.get<JobSearch>('/job-search', { signal }),
    // Un onglet laissé ouvert plusieurs jours doit s'apercevoir qu'il est temps
    // de chercher de nouveau.
    refetchOnWindowFocus: true,
  });
}

/** Le résultat d'une recherche remplace les offres gardées. */
function keepResult(queryClient: QueryClient, search: JobSearch) {
  queryClient.setQueryData(queryKeys.jobSearch, search);
  void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
}

const SEARCH = ['job-search', 'search'] as const;

/** Cherche avec de nouveaux critères ou, sans critères, avec les mêmes. */
export function useSearchOffers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: SEARCH,
    mutationFn: (criteria: JobCriteria | null) =>
      criteria
        ? api.put<JobSearch>('/job-search', criteria)
        : api.post<JobSearch>('/job-search/refresh'),
    onSuccess: (search) => keepResult(queryClient, search),
  });
}

/**
 * La dernière recherche, d'où qu'elle vienne : celle de la page, ou celle que
 * Hublot lance quand la personne revient. `undefined` s'il n'y en a pas eu.
 */
export function useLastSearch() {
  return useMutationState({
    filters: { mutationKey: SEARCH },
    select: ({ state }) => ({ status: state.status, error: state.error }),
  }).at(-1);
}

/** La page a été ouverte : plus rien n'est nouveau. */
export function useMarkOffersSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/job-search/seen'),
    onSuccess: () => {
      // La page garde ses repères « Nouvelle » ; le nombre de la navigation s'efface.
      queryClient.setQueryData<JobSearch>(
        queryKeys.jobSearch,
        (search) =>
          search && { ...search, items: search.items.map((o) => ({ ...o, is_new: false })) },
      );
      return queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
    },
  });
}

/** L'offre avec son texte. */
export function useJobOffer(id: string) {
  return useQuery({
    queryKey: queryKeys.jobOffer(id),
    queryFn: ({ signal }) => api.get<JobOfferDetail>(`/job-offers/${id}`, { signal }),
    staleTime: 10 * 60_000,
  });
}

/** Met à jour une offre dans la liste, sans la recharger. */
function patchOffer(queryClient: QueryClient, id: string, change: Partial<JobOffer>) {
  queryClient.setQueryData<JobSearch>(
    queryKeys.jobSearch,
    (search) =>
      search && {
        ...search,
        items: search.items.map((offer) => (offer.id === id ? { ...offer, ...change } : offer)),
      },
  );
}

/** Écarte une offre, ou la reprend. Elle reste à sa place jusqu'à la prochaine lecture. */
export function useHideOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, hidden }: { id: string; hidden: boolean }) =>
      api.patch<JobOffer>(`/job-offers/${id}`, { hidden }),
    onSuccess: ({ id, hidden }) => {
      patchOffer(queryClient, id, { hidden });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
    },
  });
}

/** Ajoute l'offre aux candidatures. Hublot lit ensuite l'annonce tout seul. */
export function useTrackOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Application>(`/job-offers/${id}/application`),
    onSuccess: (application, id) => {
      patchOffer(queryClient, id, { application_id: application.id });
      queryClient.setQueryData(queryKeys.applications.detail(application.id), application);
      invalidateApplications(queryClient);
    },
  });
}
