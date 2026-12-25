/**
 * Simulations d'entretien (oral, tour par tour) et entretiens réels déclarés.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type {
  AnswerResult,
  FinishResult,
  MockInterview,
  MockInterviewCreate,
  MockInterviewDetail,
  MockInterviewStart,
  Paginated,
  RealInterview,
  RealInterviewCreate,
  RealInterviewPatch,
} from './types';

// --- Simulations ------------------------------------------------------------

export function useMockInterviews() {
  return useQuery({
    queryKey: queryKeys.mockInterviews.list(null),
    queryFn: ({ signal }) =>
      api.get<Paginated<MockInterview>>('/mock-interviews', { signal, query: { limit: 200 } }),
  });
}

export function useMockInterview(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.mockInterviews.detail(id ?? ''),
    queryFn: ({ signal }) =>
      api.get<MockInterviewDetail>(`/mock-interviews/${id ?? ''}`, { signal }),
    enabled: Boolean(id),
    // La salle pilote elle-même l'état de l'entretien : pas de rechargement intempestif.
    staleTime: Infinity,
  });
}

function useInvalidateInterviews() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.mockInterviews.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
    void queryClient.invalidateQueries({ queryKey: queryKeys.progress });
    // Le suivi montre la dernière note des compétences travaillées.
    void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
    void queryClient.invalidateQueries({ queryKey: queryKeys.aiSettings });
  };
}

export function useStartMockInterview() {
  const invalidate = useInvalidateInterviews();
  return useMutation({
    mutationFn: (input: MockInterviewCreate) =>
      api.post<MockInterviewStart>('/mock-interviews', input),
    onSuccess: invalidate,
  });
}

/** Réponse à envoyer : un WAV enregistré ou un texte tapé. */
export type AnswerPayload =
  { kind: 'voice'; blob: Blob; durationMs: number } | { kind: 'text'; text: string };

/** `POST /api/mock-interviews/{id}/answer` en multipart (`index`, `audio` ou `text`, `duration_ms`). */
export function sendAnswer(
  interviewId: string,
  index: number,
  answer: AnswerPayload,
): Promise<AnswerResult> {
  const form = new FormData();
  form.append('index', String(index));
  if (answer.kind === 'voice') {
    form.append('audio', answer.blob, 'answer.wav');
    form.append('duration_ms', String(Math.round(answer.durationMs)));
  } else {
    form.append('text', answer.text);
  }
  return api.postForm<AnswerResult>(`/mock-interviews/${interviewId}/answer`, form);
}

export function useFinishMockInterview() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateInterviews();
  return useMutation({
    mutationFn: (id: string) => api.post<FinishResult>(`/mock-interviews/${id}/finish`),
    onSuccess: (result) => {
      queryClient.removeQueries({ queryKey: queryKeys.mockInterviews.detail(result.interview.id) });
      invalidate();
    },
  });
}

export function useDeleteMockInterview() {
  const invalidate = useInvalidateInterviews();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/mock-interviews/${id}`),
    onSuccess: invalidate,
  });
}

// --- Entretiens réels -------------------------------------------------------

/**
 * Entretiens réels, triés par date décroissante. Avec `forApplication`, la
 * requête ne part que si une candidature est choisie.
 */
export function useRealInterviews(
  applicationId: string | null = null,
  options: { forApplication?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.realInterviews.list(applicationId),
    queryFn: ({ signal }) =>
      api.get<Paginated<RealInterview>>('/real-interviews', {
        signal,
        query: { application_id: applicationId ?? undefined, limit: 200 },
      }),
    enabled: !options.forApplication || Boolean(applicationId),
  });
}

function useInvalidateRealInterviews() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.realInterviews.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.searchReview });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
  };
}

export function useCreateRealInterview() {
  const invalidate = useInvalidateRealInterviews();
  return useMutation({
    mutationFn: (input: RealInterviewCreate) => api.post<RealInterview>('/real-interviews', input),
    onSuccess: invalidate,
  });
}

export function useUpdateRealInterview() {
  const invalidate = useInvalidateRealInterviews();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: RealInterviewPatch }) =>
      api.patch<RealInterview>(`/real-interviews/${id}`, patch),
    onSuccess: invalidate,
  });
}

export function useDeleteRealInterview() {
  const invalidate = useInvalidateRealInterviews();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/real-interviews/${id}`),
    onSuccess: invalidate,
  });
}
