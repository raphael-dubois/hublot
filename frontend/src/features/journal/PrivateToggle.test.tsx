/**
 * Tests de la note privée : la bascule est un interrupteur accessible, son
 * explication rappelle que la note n'est jamais envoyée à l'IA, et la note
 * est enregistrée avec `is_private: true`.
 */
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../mocks/db';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { NoteEditor } from './NoteEditorDrawer';
import { PrivateToggle } from './PrivateToggle';

describe('PrivateToggle', () => {
  it('is an accessible switch explaining the AI exclusion', async () => {
    const onChange = vi.fn();
    const { user, rerender } = renderWithProviders(
      <PrivateToggle checked={false} onChange={onChange} />,
    );

    const toggle = screen.getByRole('switch', { name: 'Note privée' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(<PrivateToggle checked onChange={onChange} />);
    expect(screen.getByRole('switch', { name: 'Note privée' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Note privée' })).toHaveAccessibleDescription(
      /Jamais envoyée à l'IA/,
    );
  });
});

describe('NoteEditor', () => {
  beforeEach(async () => {
    await loginAsDemo();
  });

  it('saves a private note with is_private set to true', async () => {
    const onDone = vi.fn();
    const { user } = renderWithProviders(<NoteEditor onDone={onDone} />);

    await user.type(screen.getByLabelText('Titre'), 'Entretien confidentiel');
    await user.type(
      screen.getByLabelText('Note'),
      'Le client prépare un rachat, ne rien divulguer.',
    );
    await user.click(screen.getByRole('switch', { name: 'Note privée' }));
    await user.click(screen.getByRole('button', { name: 'Ajouter au journal' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(db().notes.find((n) => n.title === 'Entretien confidentiel')).toMatchObject({
      is_private: true,
    });
  });
});
