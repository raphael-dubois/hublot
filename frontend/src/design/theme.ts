/**
 * Thème clair ou sombre (DESIGN.md, section 2, « Quart de nuit »).
 *
 * La préférence vit dans le navigateur, comme le repli de l'assistant :
 * `auto` (par défaut) suit le réglage de l'appareil, `light` et `dark` le
 * forcent. Le thème résolu est posé sur <html> (`data-theme`), d'où les jetons
 * de `tokens.css` prennent leurs valeurs.
 *
 * `public/theme-init.js` applique la même règle avant le premier rendu, pour
 * qu'aucun écran clair ne s'affiche avant le sombre ; ce module prend le relais
 * ensuite. Les deux doivent rester d'accord sur la clé et les valeurs.
 */
import { useSyncExternalStore } from 'react';

export type ThemePreference = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'hublot.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isPreference(value: unknown): value is ThemePreference {
  return value === 'auto' || value === 'light' || value === 'dark';
}

/** Préférence enregistrée ; une valeur absente ou inconnue vaut `auto`. */
export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(stored) ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

function writeThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'auto') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Stockage inaccessible (navigation privée stricte) : le choix vaut pour la visite.
  }
}

function darkQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY)
    : null;
}

/** Le thème à afficher pour une préférence, selon le réglage de l'appareil. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  if (preference === 'auto') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

// Petit magasin partagé : la page Paramètres lit la préférence et la change.
let current: ThemePreference | null = null;
const listeners = new Set<() => void>();

function preference(): ThemePreference {
  current ??= readThemePreference();
  return current;
}

function refresh(): void {
  applyTheme(resolveTheme(preference(), darkQuery()?.matches ?? false));
  listeners.forEach((listener) => listener());
}

/** Change le thème tout de suite et le retient sur ce navigateur. */
export function setThemePreference(next: ThemePreference): void {
  current = next;
  writeThemePreference(next);
  refresh();
}

/**
 * Applique le thème et le tient à jour : quand l'appareil change de réglage
 * (en mode automatique) et quand un autre onglet change la préférence.
 * Appelé une fois au démarrage ; renvoie de quoi tout arrêter (tests).
 */
export function startThemeSync(): () => void {
  current = readThemePreference();
  refresh();

  const query = darkQuery();
  const onSystemChange = () => refresh();
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    current = readThemePreference();
    refresh();
  };
  query?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorage);
  return () => {
    query?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorage);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getServerSnapshot = (): ThemePreference => 'auto';

/** La préférence de thème et de quoi la changer. */
export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const value = useSyncExternalStore(subscribe, preference, getServerSnapshot);
  return [value, setThemePreference];
}
