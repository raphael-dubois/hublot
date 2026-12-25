/**
 * Certifications : les conseils de Hublot, les choix de la personne et la
 * recherche dans le catalogue.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type {
  Certification,
  CertificationsOverview,
  CertificationStatus,
  Paginated,
  UserCertification,
} from './types';

/** Statuts que la personne peut choisir : `suggested` est réservé à l'IA. */
export type CertificationChoice = Exclude<CertificationStatus, 'suggested'>;

/** Le serveur cherche dès deux caractères. */
export const SEARCH_MIN_LENGTH = 2;

export function useCertifications() {
  return useQuery({
    queryKey: queryKeys.certifications,
    queryFn: ({ signal }) => api.get<CertificationsOverview>('/certifications', { signal }),
  });
}

/** De nouveaux conseils remplacent les précédents ; le reste ne bouge pas. */
export function useRecommendCertifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CertificationsOverview>('/certifications/recommend'),
    onSuccess: (overview) => queryClient.setQueryData(queryKeys.certifications, overview),
  });
}

/** Attend la liste à jour : le geste n'est terminé qu'une fois visible. */
function useRefreshCertifications() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.certifications });
}

export function useSetCertification() {
  const refresh = useRefreshCertifications();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: CertificationChoice }) =>
      api.put<UserCertification>(`/certifications/${encodeURIComponent(id)}`, { status }),
    onSuccess: refresh,
  });
}

export function useRemoveCertification() {
  const refresh = useRefreshCertifications();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/certifications/${encodeURIComponent(id)}`),
    onSuccess: refresh,
  });
}

/** Cherche dans tout le catalogue ; rien tant que la saisie est trop courte. */
export function useCertificationSearch(q: string) {
  return useQuery({
    queryKey: queryKeys.certificationSearch(q),
    queryFn: ({ signal }) =>
      api.get<Paginated<Certification>>('/certifications/search', { signal, query: { q } }),
    enabled: q.length >= SEARCH_MIN_LENGTH,
    placeholderData: keepPreviousData,
  });
}
