/**
 * Tests de la section Apparence : le thème change tout de suite et le choix est
 * retenu sur le navigateur.
 */
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { THEME_STORAGE_KEY, startThemeSync } from '../../design/theme';
import { renderWithProviders } from '../../test/utils';
import { AppearanceSection } from './AppearanceSection';

let stop: () => void = () => {};

beforeEach(() => {
  window.localStorage.clear();
  stop = startThemeSync();
});

afterEach(() => stop());

describe('AppearanceSection', () => {
  it('starts on automatic and switches the theme at once', async () => {
    const { user } = renderWithProviders(<AppearanceSection />);

    const group = screen.getByRole('group', { name: 'Thème' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Automatique' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Sombre' }));
    expect(screen.getByRole('radio', { name: 'Sombre' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await user.click(screen.getByRole('radio', { name: 'Clair' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });
});
