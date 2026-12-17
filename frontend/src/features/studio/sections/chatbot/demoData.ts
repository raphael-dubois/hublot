/**
 * Données de la démonstration du Studio : dispositions, page lue, taille du
 * cadre de la fausse application.
 */
import type { AssistantPageContext } from '../../../assistant/pageContext';

export const DISPOSITIONS = [
  { id: 'column', label: 'Colonne (≥ 1600 px)' },
  { id: 'window', label: 'Fenêtre' },
  { id: 'phone', label: 'Téléphone' },
] as const;
export type Disposition = (typeof DISPOSITIONS)[number]['id'];

export const STUDIO_PAGE: AssistantPageContext = {
  ref: { kind: 'dashboard' },
  label: "Aujourd'hui",
};

/** Le cadre : la fausse application, dont les éléments `fixed` restent à l'intérieur. */
export const FRAME_SIZE: Record<Disposition, { width: string; height: string }> = {
  column: { width: '100%', height: '38rem' },
  window: { width: '100%', height: '38rem' },
  phone: { width: '24.375rem', height: '46rem' },
};
