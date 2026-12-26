/**
 * Coque de l'application connectée : rail de navigation (`Navigation`), barre
 * supérieure et barre d'onglets sur téléphone, bandeau « Mode démo IA », zone de
 * contenu et Hublot, l'assistant, dans la colonne de droite (ou replié en bulle
 * sur écran plus étroit).
 * C'est aussi elle qui fait lire les annonces toute seule (`AutoReading`) et qui
 * cherche les nouvelles offres (`useFreshOffers`).
 */
import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { useAiSettings } from '../api/ai';
import { useMe } from '../api/auth';
import { Drawer } from '../design/components/Drawer';
import { SparkIcon } from '../design/components/icons';
import { AutoReadingProvider } from '../features/ai/AutoReading';
import { AutoReadingStatus } from '../features/ai/AutoReadingStatus';
import { Assistant } from '../features/assistant/Assistant';
import { useAssistantDock } from '../features/assistant/useAssistantDock';
import { useFreshOffers } from '../features/offers/useFreshOffers';
import styles from './AppShell.module.css';
import { Logo } from './Logo';
import { Account, Avatar, MoreNavigation, Navigation, TabBar } from './Navigation';

export function AppShell() {
  const { data: user } = useMe();
  // Le bandeau suit les réglages de l'utilisateur : en mode démo (développement
  // uniquement), seules les personnes sans clé Gemini reçoivent des réponses
  // simulées.
  const { data: aiSettings } = useAiSettings();
  const [moreOpen, setMoreOpen] = useState(false);
  useFreshOffers();
  // Hublot, l'assistant : colonne de droite sur grand écran, bulle ailleurs.
  const assistant = useAssistantDock();
  // Le panneau « Plus » se referme dès qu'une page est choisie.
  const closeMore = () => setMoreOpen(false);

  if (!user) return null;

  return (
    <AutoReadingProvider>
      <div className={styles.shell} data-assistant={assistant.mode}>
        <a className="skip-link" href="#contenu">
          Aller au contenu
        </a>

        <aside className={styles.rail}>
          <Link to="/app" className={styles.brand} aria-label="Hublot, tableau de bord">
            <Logo />
          </Link>
          <Navigation />
          <div className={styles.railFoot}>
            <AutoReadingStatus />
            <Account user={user} />
          </div>
        </aside>

        <header className={styles.topbar}>
          <Link to="/app" className={styles.brand} aria-label="Hublot, tableau de bord">
            <Logo size={28} />
          </Link>
          <AutoReadingStatus compact />
          <Link to="/app/settings" className={styles.you} aria-label="Votre compte">
            <Avatar user={user} />
          </Link>
        </header>

        <main id="contenu" className={styles.main} tabIndex={-1}>
          {aiSettings?.mock_mode && (
            <p className={styles.demo}>
              <SparkIcon size={16} />
              Mode démo IA : les analyses, les questions et les évaluations sont simulées.
            </p>
          )}
          <div className={styles.content}>
            <Outlet />
          </div>
        </main>

        <TabBar moreOpen={moreOpen} onMore={() => setMoreOpen(true)} />
        <Drawer open={moreOpen} onClose={closeMore} title="Plus">
          <MoreNavigation user={user} onNavigate={closeMore} />
        </Drawer>

        <Assistant dock={assistant} />
      </div>
    </AutoReadingProvider>
  );
}
