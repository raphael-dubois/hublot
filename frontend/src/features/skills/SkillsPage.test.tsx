/**
 * Page Compétences : une annonce analysée y ajoute ce qu'il reste à apprendre.
 */
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import { db } from '../../mocks/db';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { SkillsPage } from './SkillsPage';

const group = async (name: string) =>
  within((await screen.findByRole('heading', { name })).closest('section') as HTMLElement);

beforeEach(async () => {
  await loginAsDemo();
});

describe('SkillsPage', () => {
  it('sorts what the offers ask for from what the person already has', async () => {
    const offer = db().applications.find((a) => a.offer_text);
    await api.post(`/applications/${offer?.id ?? ''}/analyze`);
    renderWithProviders(<SkillsPage />);

    const todo = await group('À développer');
    expect(todo.getByText('Kubernetes')).toBeInTheDocument();
    expect(todo.getAllByText('demandée par 1 annonce').length).toBeGreaterThan(0);
    const acquired = await group('Acquises');
    expect(acquired.getByText('Rust')).toBeInTheDocument();
    expect(acquired.queryByText('Kubernetes')).not.toBeInTheDocument();
  });

  it('moves an acquired skill to the profile', async () => {
    await api.post('/skills', { name: 'Kubernetes', status: 'learning' });
    await api.patch('/skills/kubernetes', { status: 'acquired' });
    const profile = await api.get<{ skills: string[] }>('/profile');
    expect(profile.skills).toContain('Kubernetes');
  });
});
