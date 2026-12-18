/**
 * Tests du thème : la préférence enregistrée, sa résolution selon l'appareil,
 * et le suivi du réglage système en mode automatique.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  startThemeSync,
  useThemePreference,
} from './theme';

/** Réglage « sombre » de l'appareil, modifiable en cours de test. */
function fakeSystemScheme(initiallyDark: boolean) {
  let matches = initiallyDark;
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return matches;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    })),
  );
  return (dark: boolean) => {
    matches = dark;
    listeners.forEach((listener) => listener());
  };
}

const appliedTheme = () => document.documentElement.dataset.theme;

let stop: () => void = () => {};

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

describe('resolveTheme', () => {
  it('follows the device in automatic mode and the choice otherwise', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('readThemePreference', () => {
  it('falls back to automatic for a missing or unknown value', () => {
    expect(readThemePreference()).toBe('auto');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(readThemePreference()).toBe('auto');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readThemePreference()).toBe('dark');
  });
});

describe('theme sync', () => {
  it('applies the device scheme in automatic mode and follows its changes', () => {
    const setSystemDark = fakeSystemScheme(true);
    stop = startThemeSync();
    expect(appliedTheme()).toBe('dark');

    setSystemDark(false);
    expect(appliedTheme()).toBe('light');
  });

  it('keeps a forced theme when the device changes', () => {
    const setSystemDark = fakeSystemScheme(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    stop = startThemeSync();
    expect(appliedTheme()).toBe('dark');

    setSystemDark(true);
    setSystemDark(false);
    expect(appliedTheme()).toBe('dark');
  });

  it('stores a forced choice and forgets it when going back to automatic', () => {
    fakeSystemScheme(false);
    stop = startThemeSync();

    setThemePreference('dark');
    expect(appliedTheme()).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    setThemePreference('auto');
    expect(appliedTheme()).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('works without media queries (light theme)', () => {
    vi.stubGlobal('matchMedia', undefined);
    stop = startThemeSync();
    expect(appliedTheme()).toBe('light');
  });

  it('shares the preference with the components that read it', () => {
    fakeSystemScheme(false);
    stop = startThemeSync();
    const { result } = renderHook(() => useThemePreference());
    expect(result.current[0]).toBe('auto');

    act(() => result.current[1]('light'));
    expect(result.current[0]).toBe('light');
    expect(appliedTheme()).toBe('light');
  });
});
