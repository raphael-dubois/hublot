/**
 * Section « Chatbot » du Studio : Hublot AI, l'assistant, avec ses vrais
 * composants. D'abord une démonstration dans une fausse application (les
 * trois dispositions, un faux échange local, chaque animation réglable),
 * puis chaque état et chaque variante côte à côte.
 */
import studio from '../Studio.module.css';
import { ChatbotDemo } from './chatbot/ChatbotDemo';
import {
  LauncherGallery,
  PhaseGallery,
  StreamGallery,
  ThinkingGallery,
  TransitionGallery,
  WelcomeGallery,
} from './chatbot/ChatbotGalleries';

export function ChatbotSection() {
  return (
    <>
      <p className={studio.lead}>
        Hublot AI, l'assistant, tel qu'il est dans l'application, branché ici sur un faux échange
        (aucun appel réseau). Les réglages par défaut sont ceux de l'application.
      </p>
      <h3 className={studio.subheading}>Démonstration</h3>
      <ChatbotDemo />
      <h3 className={studio.subheading}>La bulle repliée</h3>
      <LauncherGallery />
      <h3 className={studio.subheading}>Ouverture et fermeture</h3>
      <TransitionGallery />
      <h3 className={studio.subheading}>Les phases de l'échange</h3>
      <PhaseGallery />
      <h3 className={studio.subheading}>Jusqu'au premier mot</h3>
      <ThinkingGallery />
      <h3 className={studio.subheading}>Texte de la réponse</h3>
      <StreamGallery />
      <h3 className={studio.subheading}>Accueil</h3>
      <WelcomeGallery />
    </>
  );
}
