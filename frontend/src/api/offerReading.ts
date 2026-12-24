/**
 * Remplir une candidature à partir d'une annonce : ce que l'IA y lit, et les
 * candidatures déjà suivies qui semblent viser la même.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from './client';
import { queryKeys } from './keys';
import type { ApplicationSummary, ExtractedOffer, Paginated } from './types';

/** `POST /api/applications/extract` : rien n'est enregistré. */
export function useReadOffer() {
  return useMutation({
    mutationFn: (text: string) => api.post<ExtractedOffer>('/applications/extract', { text }),
  });
}

/** Ce qui permet de reconnaître une annonce. Un champ encore vide vaut `''`. */
export type OfferIdentity = Record<'company' | 'job_title' | 'offer_url', string>;

/**
 * Candidatures semblables, dès que l'entreprise et le poste, ou l'adresse de
 * l'annonce, sont connus. C'est une aide : une erreur ne se voit pas.
 *
 * `paused` : la personne enregistre. On garde le dernier résultat sans chercher
 * de nouveau, car la candidature qui se crée se ressemblerait à elle-même.
 */
export function useSimilarApplications(
  offer: OfferIdentity,
  { paused }: { paused: boolean },
): ApplicationSummary[] {
  const queryClient = useQueryClient();
  useEffect(() => {
    // Une recherche déjà partie pourrait répondre après la création.
    if (paused) void queryClient.cancelQueries({ queryKey: ['applications', 'similar'] });
  }, [paused, queryClient]);

  const known =
    (offer.company !== '' && offer.job_title !== '') || offer.offer_url.startsWith('http');
  const { data } = useQuery({
    queryKey: queryKeys.applications.similar(offer),
    queryFn: ({ signal }) =>
      api.get<Paginated<ApplicationSummary>>('/applications/similar', {
        signal,
        query: { ...offer },
      }),
    enabled: known && !paused,
    // L'alerte ne clignote pas pendant que la personne finit d'écrire.
    placeholderData: keepPreviousData,
  });
  return known ? (data?.items ?? []) : [];
}
