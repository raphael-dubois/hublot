/**
 * Corrections d'un message, enregistrées toutes seules après une pause, et tout
 * de suite quand la personne passe à autre chose.
 *
 * Le texte à l'écran vient du clavier, jamais de la réponse du serveur : un
 * enregistrement qui se termine ne touche pas à ce qui vient d'être tapé.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { type MessageText, useUpdateMessage } from '../../../api/messages';
import type { ApplicationMessage } from '../../../api/types';
import { useToast } from '../../../design/components/toastContext';

const PAUSE_MS = 800;

type Draft = MessageText & { id: string };

export function useCorrections(applicationId: string, message: ApplicationMessage | undefined) {
  const { mutateAsync } = useUpdateMessage(applicationId);
  const { error: showError } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  /** Texte pas encore envoyé, et dernier envoi (vrai s'il a réussi). */
  const unsent = useRef<Draft | null>(null);
  const sending = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<number | undefined>(undefined);

  // Un brouillon ne vaut que pour son message : après un changement de version,
  // c'est le texte de l'autre qui s'affiche.
  const text: MessageText =
    draft && draft.id === message?.id
      ? { subject: draft.subject, body: draft.body }
      : { subject: message?.subject ?? '', body: message?.body ?? '' };

  /** Envoie ce qui ne l'est pas encore ; vrai quand tout est enregistré. */
  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    const next = unsent.current;
    // Un message vide est refusé : le dernier texte enregistré reste.
    if (next && next.body.trim() !== '') {
      unsent.current = null;
      sending.current = mutateAsync(next).then(
        () => {
          if (!unsent.current) setState('saved');
          return true;
        },
        () => {
          // Gardé pour « Réessayer », sauf si la personne a écrit depuis.
          unsent.current ??= next;
          setState('failed');
          return false;
        },
      );
    }
    return sending.current;
  }, [mutateAsync]);

  const change = (patch: Partial<MessageText>) => {
    if (!message) return;
    const next = { id: message.id, ...text, ...patch };
    setDraft(next);
    setState('saving');
    unsent.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), PAUSE_MS);
  };

  /** À la fermeture. L'écran n'est plus là pour dire qu'un envoi a échoué. */
  const leave = useCallback(async () => {
    // Le texte envoyé est déjà dans la liste ; un message vidé retrouve le sien.
    setDraft(null);
    if (!(await save())) showError("Vos dernières corrections n'ont pas pu être enregistrées.");
  }, [save, showError]);

  // La page peut changer sans que le panneau soit fermé (bouton « Précédent »).
  useEffect(() => () => void leave(), [leave]);

  return { text, state, change, save, leave };
}
