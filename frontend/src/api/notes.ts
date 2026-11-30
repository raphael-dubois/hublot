/**
 * Journal de bord : notes, filtres, et extraction d'histoires STAR.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { type NoteFilters, queryKeys } from './keys';
import type { CareerStory, Note, NoteCreate, NotePatch, Paginated } from './types';

export function useNotes(filters: NoteFilters = {}) {
  return useQuery({
    queryKey: queryKeys.notes.list(filters),
    queryFn: ({ signal }) =>
      api.get<Paginated<Note>>('/notes', { signal, query: { ...filters, limit: 200 } }),
    placeholderData: keepPreviousData,
  });
}

function useInvalidateNotes() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notes.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
}

export function useCreateNote() {
  const invalidate = useInvalidateNotes();
  return useMutation({
    mutationFn: (input: NoteCreate) => api.post<Note>('/notes', input),
    onSuccess: invalidate,
  });
}

export function useUpdateNote() {
  const invalidate = useInvalidateNotes();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: NotePatch }) =>
      api.patch<Note>(`/notes/${id}`, patch),
    onSuccess: invalidate,
  });
}

export function useDeleteNote() {
  const invalidate = useInvalidateNotes();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/notes/${id}`),
    onSuccess: invalidate,
  });
}

export function useExtractStories() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateNotes();
  return useMutation({
    mutationFn: (noteId: string) =>
      api.post<{ items: CareerStory[] }>(`/notes/${noteId}/extract-stories`),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.stories.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiSettings });
    },
  });
}
