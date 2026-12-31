/**
 * Recherches d'offres enregistrées : les offres gardées par Hublot pour chacune, ce
 * qui les relance, et ce que la personne fait de chaque offre.
 */
import {
  type QueryClient,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateApplications } from './applications';
import { api } from './client';
import { queryKeys } from './keys';
import type {
  Application,
  JobOffer,
  JobOfferDetail,
  JobSearchCreate,
  JobSearchDetail,
  JobSearchesOverview,
  JobSearchPatch,
} from './types';

export function useJobSearches() {
  return useQuery({
    queryKey: queryKeys.jobSearches.list,
    queryFn: ({ signal }) => api.get<JobSearchesOverview>('/job-searches', { signal }),
    // Le serveur cherche aussi quand l'onglet est ailleurs.
    refetchOnWindowFocus: true,
  });
}

/** Une recherche et ses offres. */
export function useJobSearch(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.jobSearches.detail(id ?? ''),
    enabled: id !== undefined,
    queryFn: ({ signal }) => api.get<JobSearchDetail>(`/job-searches/${id}`, { signal }),
    refetchOnWindowFocus: true,
  });
}

/** Garde la réponse du serveur : les offres de la recherche, et sa ligne dans la liste. */
export function keepSearch(queryClient: QueryClient, detail: JobSearchDetail) {
  queryClient.setQueryData(queryKeys.jobSearches.detail(detail.id), detail);
  queryClient.setQueryData<JobSearchesOverview>(queryKeys.jobSearches.list, (list) => {
    if (!list) return list;
    const { offers: _offers, ...search } = detail;
    const known = list.items.some(({ id }) => id === search.id);
    const items = known
      ? list.items.map((item) => (item.id === search.id ? search : item))
      : [...list.items, search];
    return { ...list, items, total: items.length };
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
  // Une recherche qui change rend caduc ce qu'un agent proposait pour elle.
  void queryClient.invalidateQueries({ queryKey: queryKeys.searchProposals });
}

/** Nouvelle recherche : le service répond avant qu'elle soit enregistrée. */
export function useCreateSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (search: JobSearchCreate) => api.post<JobSearchDetail>('/job-searches', search),
    onSuccess: (detail) => keepSearch(queryClient, detail),
  });
}

/** Ce qui interroge le service : de nouveaux critères ou, sans `change`, les mêmes. */
export interface SearchRun {
  id: string;
  change: JobSearchPatch | null;
}

const RUN = ['job-searches', 'run'] as const;

/** Relance une recherche. Une à la fois : la dernière demande a toujours le dernier mot. */
export function useRunSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: RUN,
    scope: { id: 'job-search-run' },
    mutationFn: ({ id, change }: SearchRun) =>
      change
        ? api.patch<JobSearchDetail>(`/job-searches/${id}`, change)
        : api.post<JobSearchDetail>(`/job-searches/${id}/refresh`),
    onSuccess: (detail) => keepSearch(queryClient, detail),
  });
}

/** Vrai tant que le service répond pour cette recherche, même après un détour ailleurs. */
export function useIsSearching(id: string | undefined): boolean {
  return (
    useIsMutating({
      mutationKey: RUN,
      predicate: ({ state }) => (state.variables as SearchRun | undefined)?.id === id,
    }) > 0
  );
}

/** Change le nom ou l'alerte d'une recherche, sans interroger le service. */
export function useUpdateSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...change }: { id: string } & Pick<JobSearchPatch, 'name' | 'alerts'>) =>
      api.patch<JobSearchDetail>(`/job-searches/${id}`, change),
    onSuccess: (detail) => keepSearch(queryClient, detail),
  });
}

export function useDeleteSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/job-searches/${id}`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.jobSearches.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.searchProposals });
      // La liste est à jour quand la suppression se termine.
      return queryClient.invalidateQueries({ queryKey: queryKeys.jobSearches.list });
    },
  });
}

/** La personne a ouvert cette recherche : ses offres et ses notifications sont vues. */
export function useMarkSearchSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/job-searches/${id}/seen`),
    onSuccess: () => {
      // Une offre partagée n'est plus nouvelle dans les autres recherches non plus.
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobSearches.list });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
    },
  });
}

/** L'offre avec son texte. */
export function useJobOffer(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.jobOffer(id ?? ''),
    enabled: id !== undefined,
    queryFn: ({ signal }) => api.get<JobOfferDetail>(`/job-offers/${id}`, { signal }),
    staleTime: 10 * 60_000,
  });
}

/** Met à jour une offre partout où elle est déjà lue, sans rien recharger. */
function patchOffer(queryClient: QueryClient, id: string, change: Partial<JobOffer>) {
  queryClient.setQueriesData<JobSearchDetail>(
    { queryKey: queryKeys.jobSearches.details },
    (search) =>
      search && {
        ...search,
        offers: search.offers.map((offer) => (offer.id === id ? { ...offer, ...change } : offer)),
      },
  );
  queryClient.setQueryData<JobOfferDetail>(
    queryKeys.jobOffer(id),
    (offer) => offer && { ...offer, ...change },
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
