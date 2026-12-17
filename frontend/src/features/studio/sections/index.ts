/**
 * Registre des sections du Studio, dans l'ordre de la page. Chaque section vit
 * dans son propre fichier ; pour la remplir, on ne modifie que ce fichier.
 */
import type { ComponentType } from 'react';
import { ChatbotSection } from './ChatbotSection';
import { InterviewSection } from './InterviewSection';
import { LogoSection } from './LogoSection';
import { MicroSection } from './MicroSection';
import { OrbSection } from './OrbSection';

export interface StudioSectionEntry {
  /** Ancre de la section (`/studio#orb`). */
  id: string;
  title: string;
  Component: ComponentType;
}

export const STUDIO_SECTIONS: readonly StudioSectionEntry[] = [
  { id: 'logo', title: 'Logo', Component: LogoSection },
  { id: 'orb', title: 'Orbe', Component: OrbSection },
  { id: 'interview', title: 'Entretien', Component: InterviewSection },
  { id: 'chatbot', title: 'Chatbot', Component: ChatbotSection },
  { id: 'micro', title: 'Micro-interactions', Component: MicroSection },
];
