/**
 * Mémoire de carrière : réalisations au format STAR.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { CareerStory, Paginated, StoryCreate, StoryPatch } from './types';

export function useStories(q = '') {
  return useQuery({
    queryKey: queryKeys.stories.list(q),
    queryFn: ({ signal }) =>
      api.get<Paginated<CareerStory>>('/stories', {
        signal,
        query: { q: q || undefined, limit: 200 },
      }),
    placeholderData: keepPreviousData,
  });
}

function useInvalidateStories() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.stories.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
}

export function useCreateStory() {
  const invalidate = useInvalidateStories();
  return useMutation({
    mutationFn: (input: StoryCreate) => api.post<CareerStory>('/stories', input),
    onSuccess: invalidate,
  });
}

export function useUpdateStory() {
  const invalidate = useInvalidateStories();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: StoryPatch }) =>
      api.patch<CareerStory>(`/stories/${id}`, patch),
    onSuccess: invalidate,
  });
}

export function useDeleteStory() {
  const invalidate = useInvalidateStories();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/stories/${id}`),
    onSuccess: invalidate,
  });
}
