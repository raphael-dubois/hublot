/**
 * Hublot AI, l'assistant, dans la coque de l'application (DESIGN.md, section 5) :
 * - grand écran (≥ 100rem) : une colonne à droite, dans l'espace laissé libre
 *   par le contenu, que l'on peut replier en bulle ; le choix est retenu ;
 * - écran plus étroit : la bulle flotte en bas à droite et ouvre une fenêtre ;
 * - téléphone (< 48rem) : la fenêtre prend tout l'écran.
 *
 * La conversation reste la même d'un mode à l'autre. La salle d'entretien, hors
 * de la coque, n'a pas d'assistant. Ce composant lit les données (page
 * ouverte, conversation, clé Gemini, prénom) ; `AssistantView` les montre.
 */
import { useId } from 'react';
import { useLocation } from 'react-router';
import { useAiSettings } from '../../api/ai';
import { useMe } from '../../api/auth';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { History } from './AssistantPanel';
import { AssistantView } from './AssistantView';
import { pageContextFor } from './pageContext';
import type { AssistantDock } from './useAssistantDock';
import { useAssistantChat } from './useAssistantChat';

/** En dessous, la fenêtre de Hublot prend tout l'écran. */
export const COMPACT_QUERY = '(max-width: 48rem)';

export function Assistant({ dock }: { dock: AssistantDock }) {
  const { pathname, search } = useLocation();
  const page = pageContextFor(pathname, search);
  const chat = useAssistantChat(page.ref);
  const titleId = useId();
  const compact = useMediaQuery(COMPACT_QUERY);
  const { data: ai } = useAiSettings();
  const { data: user } = useMe();
  const needsKey = ai !== undefined && !ai.has_own_key && !ai.mock_mode;
  const firstName = user?.display_name.trim().split(/\s+/)[0] ?? '';

  return (
    <AssistantView
      mode={dock.mode}
      compact={compact}
      chat={chat}
      page={page}
      needsKey={needsKey}
      firstName={firstName}
      renderHistory={(onOpen) => <History chat={chat} onOpen={onOpen} />}
      onOpen={dock.open}
      onClose={dock.close}
      titleId={titleId}
    />
  );
}
