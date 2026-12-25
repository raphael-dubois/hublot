/**
 * Messages prêts à envoyer d'une candidature : les faire écrire par l'IA, les
 * corriger, les supprimer. La liste va du plus récent au plus ancien.
 */
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { ApplicationMessage, MessageKind, Paginated } from './types';

type MessageList = Paginated<ApplicationMessage>;

export function useMessages(applicationId: string) {
  return useQuery({
    queryKey: queryKeys.messages(applicationId),
    queryFn: ({ signal }) =>
      api.get<MessageList>(`/applications/${applicationId}/messages`, {
        signal,
        query: { limit: 200 },
      }),
  });
}

/** Un message écrit ou supprimé change ce qu'il reste à faire aujourd'hui. */
function useInvalidatePriorities() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
}

/** Change la liste gardée en cache, sans la relire. */
function useEditList(applicationId: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.messages(applicationId);
  return (edit: (items: ApplicationMessage[]) => ApplicationMessage[]) => {
    const list = queryClient.getQueryData<MessageList>(queryKey);
    if (!list) {
      void queryClient.invalidateQueries({ queryKey });
      return;
    }
    // Une relecture déjà partie rapporterait l'ancienne liste.
    void queryClient.cancelQueries({ queryKey });
    const items = edit(list.items);
    queryClient.setQueryData<MessageList>(queryKey, {
      items,
      total: list.total + items.length - list.items.length,
    });
  };
}

/** Message demandé à l'IA. */
export interface MessageRequest {
  kind: MessageKind;
  /** Demande de la personne pour réécrire le dernier message (vide : une autre
   * version, sans précision). Absente pour un message écrit de zéro. */
  instructions?: string;
}

const writeKey = (applicationId: string) => ['messages', 'write', applicationId] as const;

/** Fait écrire un message par l'IA. Les précédents restent. */
export function useWriteMessage(applicationId: string) {
  const editList = useEditList(applicationId);
  const invalidatePriorities = useInvalidatePriorities();
  return useMutation({
    mutationKey: writeKey(applicationId),
    mutationFn: (request: MessageRequest) =>
      api.post<ApplicationMessage>(`/applications/${applicationId}/messages`, request),
    onSuccess: (message) => {
      editList((items) => [message, ...items]);
      invalidatePriorities();
    },
  });
}

/**
 * Dernière demande de ce type : l'IA continue d'écrire quand le panneau se ferme
 * ou que la page change. `undefined` si rien n'a été demandé récemment.
 */
export function useLastWriting(applicationId: string, kind: MessageKind | null) {
  const requestOf = (state: { variables: unknown }) => state.variables as MessageRequest;
  return useMutationState({
    filters: {
      mutationKey: writeKey(applicationId),
      predicate: ({ state }) => requestOf(state).kind === kind,
    },
    select: ({ state }) => ({
      status: state.status,
      error: state.error,
      request: requestOf(state),
    }),
  }).at(-1);
}

/** Objet et corps d'un message, tels que la personne les corrige. */
export interface MessageText {
  subject: string;
  body: string;
}

export function useUpdateMessage(applicationId: string) {
  const editList = useEditList(applicationId);
  return useMutation({
    // L'une après l'autre : la dernière correction a le dernier mot.
    scope: { id: 'messages' },
    mutationFn: ({ id, ...text }: MessageText & { id: string }) =>
      api.patch<ApplicationMessage>(`/messages/${id}`, text),
    // La liste garde tout de suite le texte tapé. La réponse du serveur ne le
    // remplace jamais : la personne a pu continuer d'écrire.
    onMutate: ({ id, ...text }) =>
      editList((items) => items.map((item) => (item.id === id ? { ...item, ...text } : item))),
  });
}

export function useDeleteMessage(applicationId: string) {
  const editList = useEditList(applicationId);
  const invalidatePriorities = useInvalidatePriorities();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/messages/${id}`),
    onSuccess: (_data, id) => {
      editList((items) => items.filter((item) => item.id !== id));
      invalidatePriorities();
    },
  });
}
