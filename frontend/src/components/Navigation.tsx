/**
 * La navigation de la coque (DESIGN.md, section 5) : aujourd'hui, puis deux
 * chapitres. « Votre recherche » réunit ce qui bouge en ce moment ; « Votre
 * parcours », ce qui suit la personne d'un poste à l'autre. Le même plan sert au
 * rail, à la barre d'onglets du téléphone et à son panneau « Plus ».
 *
 * Un nombre ne s'affiche que s'il appelle un geste : de nouvelles offres à lire,
 * des relances à faire.
 */
import { NavLink, matchPath, useLocation, useNavigate } from 'react-router';
import { useLogout } from '../api/auth';
import type { User } from '../api/types';
import { MoreIcon } from '../design/components/icons';
import { NavIcon, type NavIconName } from './NavIcon';
import styles from './Navigation.module.css';
import { useNavCounts } from './useNavCounts';

interface NavItem {
  to: string;
  label: string;
  icon: NavIconName;
  end?: boolean;
}

const TODAY: NavItem = { to: '/app', label: "Aujourd'hui", icon: 'today', end: true };

const SEARCH: NavItem[] = [
  { to: '/app/offers', label: 'Offres', icon: 'offers' },
  { to: '/app/applications', label: 'Candidatures', icon: 'applications' },
  { to: '/app/interviews', label: 'Entretiens', icon: 'interviews' },
];

const CAREER: NavItem[] = [
  { to: '/app/skills', label: 'Compétences', icon: 'skills' },
  { to: '/app/journal', label: 'Journal de bord', icon: 'journal' },
  { to: '/app/memory', label: 'Mémoire de carrière', icon: 'memory' },
];

const SETTINGS: NavItem = { to: '/app/settings', label: 'Paramètres', icon: 'settings' };

/** Ce que dit un nombre, pour qui ne voit pas l'icône à côté. */
function countLabel(to: string, count: number): string {
  if (to === '/app/offers') return count > 1 ? `${count} nouvelles offres` : '1 nouvelle offre';
  return count > 1 ? `${count} relances à faire` : '1 relance à faire';
}

function Count({ to, value }: { to: string; value: number }) {
  const label = countLabel(to, value);
  return (
    <span className={styles.count} title={label}>
      <span aria-hidden="true">{value > 99 ? '99+' : value}</span>
      <span className="visually-hidden">, {label}</span>
    </span>
  );
}

function Entries({ items, onNavigate }: { items: readonly NavItem[]; onNavigate?: () => void }) {
  const counts = useNavCounts();
  return items.map(({ to, label, icon, end }) => (
    <li key={to}>
      <NavLink to={to} end={end} className={styles.link} onClick={onNavigate}>
        <NavIcon name={icon} />
        <span className={styles.label}>{label}</span>
        {counts[to] ? <Count to={to} value={counts[to]} /> : null}
      </NavLink>
    </li>
  ));
}

function Chapter({
  id,
  title,
  items,
  onNavigate,
}: {
  id: string;
  title: string;
  items: readonly NavItem[];
  onNavigate?: () => void;
}) {
  return (
    <div>
      <p className={styles.chapter} id={id}>
        {title}
      </p>
      <ul aria-labelledby={id}>
        <Entries items={items} onNavigate={onNavigate} />
      </ul>
    </div>
  );
}

/** Le plan entier, dans le rail. */
export function Navigation() {
  return (
    <nav aria-label="Navigation principale" className={styles.nav}>
      <ul>
        <Entries items={[TODAY]} />
      </ul>
      <Chapter id="nav-search" title="Votre recherche" items={SEARCH} />
      <Chapter id="nav-career" title="Votre parcours" items={CAREER} />
    </nav>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

export function Avatar({ user }: { user: User }) {
  return user.avatar_url ? (
    <img className={styles.avatar} src={user.avatar_url} alt="" width={36} height={36} />
  ) : (
    <span className={styles.avatar} aria-hidden="true">
      {initials(user.display_name)}
    </span>
  );
}

/** Se déconnecter, puis revenir à l'accueil. */
function useLeave() {
  const logout = useLogout();
  const navigate = useNavigate();
  return {
    leaving: logout.isPending,
    leave: () =>
      logout.mutate(undefined, { onSettled: () => void navigate('/', { replace: true }) }),
  };
}

/** Bas du rail : la personne, ses réglages, la sortie. */
export function Account({ user }: { user: User }) {
  const { leaving, leave } = useLeave();
  return (
    <div className={styles.account}>
      <Avatar user={user} />
      <span className={styles.name}>{user.display_name}</span>
      <NavLink
        to={SETTINGS.to}
        className={styles.tool}
        aria-label={SETTINGS.label}
        title={SETTINGS.label}
      >
        <NavIcon name="settings" size={20} />
      </NavLink>
      <button
        type="button"
        className={styles.tool}
        aria-label="Se déconnecter"
        title="Se déconnecter"
        disabled={leaving}
        onClick={leave}
      >
        <NavIcon name="logout" size={20} />
      </button>
    </div>
  );
}

/** Ce que la barre d'onglets ne montre pas, dans le panneau « Plus ». */
export function MoreNavigation({ user, onNavigate }: { user: User; onNavigate: () => void }) {
  const { leaving, leave } = useLeave();
  return (
    <nav aria-label="Autres pages" className={styles.nav}>
      <Chapter id="more-career" title="Votre parcours" items={CAREER} onNavigate={onNavigate} />
      <div>
        <p className={styles.chapter} id="more-account">
          {user.display_name}
        </p>
        <ul aria-labelledby="more-account">
          <Entries items={[SETTINGS]} onNavigate={onNavigate} />
          <li>
            <button type="button" className={styles.link} disabled={leaving} onClick={leave}>
              <NavIcon name="logout" />
              <span className={styles.label}>Se déconnecter</span>
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}

/** Téléphone et tablette : les quatre pages du quotidien, sous le pouce. */
export function TabBar({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const { pathname } = useLocation();
  const counts = useNavCounts();
  const elsewhere = [...CAREER, SETTINGS].some(({ to }) =>
    matchPath({ path: to, end: false }, pathname),
  );
  return (
    <nav aria-label="Pages du quotidien" className={styles.tabs}>
      <ul>
        {[TODAY, ...SEARCH].map(({ to, label, icon, end }) => (
          <li key={to}>
            <NavLink to={to} end={end} className={styles.tab}>
              <span className={styles.tabIcon}>
                <NavIcon name={icon} size={24} />
                {counts[to] ? <Count to={to} value={counts[to]} /> : null}
              </span>
              {label}
            </NavLink>
          </li>
        ))}
        <li>
          <button
            type="button"
            className={styles.tab}
            data-current={elsewhere || undefined}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            onClick={onMore}
          >
            <span className={styles.tabIcon}>
              <MoreIcon size={24} />
            </span>
            Plus
          </button>
        </li>
      </ul>
    </nav>
  );
}
