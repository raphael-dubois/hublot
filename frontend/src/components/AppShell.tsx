/**
 * Coque de l'application connectée : rail de navigation groupé par les trois
 * temps du produit (Chercher, Décrocher, Évoluer), barre supérieure et menu
 * en panneau sur mobile, bandeau « Mode démo IA », zone de contenu et Hublot,
 * l'assistant, dans la colonne de droite (ou en orbe sur écran plus étroit).
 * C'est aussi elle qui fait lire les annonces toute seule (`AutoReading`) et qui dit
 * ce qui est arrivé entre-temps (`NotificationBell`).
 */
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useAiSettings } from '../api/ai';
import { useLogout, useMe } from '../api/auth';
import type { User } from '../api/types';
import { Drawer } from '../design/components/Drawer';
import { MenuIcon, SparkIcon } from '../design/components/icons';
import { AutoReadingProvider } from '../features/ai/AutoReading';
import { AutoReadingStatus } from '../features/ai/AutoReadingStatus';
import { Assistant } from '../features/assistant/Assistant';
import { useAssistantDock } from '../features/assistant/useAssistantDock';
import styles from './AppShell.module.css';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';
import { useArrival } from './useArrival';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
}

interface NavGroup {
  /** Temps du produit ; `null` pour les entrées hors groupe. */
  title: string | null;
  items: NavItem[];
}

const NAVIGATION: NavGroup[] = [
  { title: null, items: [{ to: '/app', label: "Aujourd'hui", end: true }] },
  {
    title: 'Chercher',
    items: [
      { to: '/app/offers', label: 'Offres' },
      { to: '/app/applications', label: 'Candidatures' },
    ],
  },
  { title: 'Décrocher', items: [{ to: '/app/interviews', label: 'Entretiens' }] },
  {
    title: 'Évoluer',
    items: [
      { to: '/app/journal', label: 'Journal de bord' },
      { to: '/app/memory', label: 'Mémoire de carrière' },
      { to: '/app/skills', label: 'Compétences' },
    ],
  },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Navigation principale" className={styles.nav}>
      {NAVIGATION.map((group, i) => (
        <div key={group.title ?? i} className={styles.group}>
          {group.title && (
            <p className={styles.groupTitle} id={`nav-group-${i}`}>
              {group.title}
            </p>
          )}
          <ul aria-labelledby={group.title ? `nav-group-${i}` : undefined}>
            {group.items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={styles.link} onClick={onNavigate}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserBlock({ user, onNavigate }: { user: User; onNavigate?: () => void }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <div className={styles.user}>
      <NavLink to="/app/settings" className={styles.link} onClick={onNavigate}>
        Paramètres
      </NavLink>
      <div className={styles.identity}>
        {user.avatar_url ? (
          <img className={styles.avatar} src={user.avatar_url} alt="" width={36} height={36} />
        ) : (
          <span className={styles.avatar} aria-hidden="true">
            {initials(user.display_name)}
          </span>
        )}
        <div className={styles.identityText}>
          <span className={styles.name}>{user.display_name}</span>
          <button
            type="button"
            className={styles.logout}
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, { onSettled: () => void navigate('/', { replace: true }) })
            }
          >
            Se déconnecter
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const { data: user } = useMe();
  // Le bandeau suit les réglages de l'utilisateur : en mode démo (développement
  // uniquement), seules les personnes sans clé Gemini reçoivent des réponses
  // simulées.
  const { data: aiSettings } = useAiSettings();
  const [menuOpen, setMenuOpen] = useState(false);
  const arrival = useArrival();
  // Hublot, l'assistant : colonne de droite sur grand écran, orbe ailleurs.
  const assistant = useAssistantDock();
  // Le menu mobile se referme dès qu'une page est choisie.
  const closeMenu = () => setMenuOpen(false);

  if (!user) return null;

  return (
    <AutoReadingProvider>
      <div className={styles.shell} data-assistant={assistant.mode}>
        <a className="skip-link" href="#contenu">
          Aller au contenu
        </a>

        <aside className={styles.rail}>
          <div className={styles.railHead}>
            <Link to="/app" className={styles.brand} aria-label="Hublot, tableau de bord">
              <Logo />
            </Link>
            <NotificationBell />
          </div>
          <Navigation />
          <div className={styles.railFoot}>
            <AutoReadingStatus />
            <UserBlock user={user} />
          </div>
        </aside>

        <header className={styles.topbar}>
          <Link to="/app" className={styles.brand} aria-label="Hublot, tableau de bord">
            <Logo size={28} />
          </Link>
          <div className={styles.topTools}>
            <AutoReadingStatus compact />
            <NotificationBell />
          </div>
          <button
            type="button"
            className={styles.menuButton}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon size={20} />
            Menu
          </button>
        </header>
        <Drawer open={menuOpen} onClose={closeMenu} title="Menu">
          <div className={styles.drawerNav}>
            <Navigation onNavigate={closeMenu} />
            <UserBlock user={user} onNavigate={closeMenu} />
          </div>
        </Drawer>

        <p className="visually-hidden" role="status">
          {arrival}
        </p>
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

        <Assistant dock={assistant} />
      </div>
    </AutoReadingProvider>
  );
}
