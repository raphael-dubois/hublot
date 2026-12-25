/**
 * Infobulle « ? » : ouverte et refermée au clavier, au survol et au clic, sans
 * jamais fermer le panneau latéral qui la contient.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InfoTip } from './InfoTip';

const EXPLANATION = 'Une phrase plus longue.';
const tip = () => (
  <InfoTip label="Compatibilité">
    <strong>Une phrase</strong> plus longue.
  </InfoTip>
);
const trigger = () => screen.getByRole('button', { name: 'Aide : Compatibilité' });

afterEach(() => vi.useRealTimers());

describe('InfoTip', () => {
  it('announces the explanation when opened from the keyboard, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(tip());
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');

    await user.tab();
    await user.keyboard('{Enter}');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(EXPLANATION);

    await user.keyboard('{Escape}');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(trigger()).toHaveFocus();
  });

  it('keeps Escape for itself while it is open', () => {
    const onKeyDown = vi.fn();
    render(<div onKeyDown={onKeyDown}>{tip()}</div>);
    fireEvent.click(trigger());
    fireEvent.keyDown(trigger(), { key: 'Escape' });
    expect(onKeyDown).not.toHaveBeenCalled();

    // Refermée, elle laisse passer Échap : le panneau latéral peut se fermer.
    fireEvent.keyDown(trigger(), { key: 'Escape' });
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  it('follows the mouse, and stays once clicked', () => {
    vi.useFakeTimers();
    render(tip());
    const area = trigger().parentElement as HTMLElement;
    const wait = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });

    fireEvent.pointerEnter(area, { pointerType: 'mouse' });
    wait(500);
    expect(screen.getByRole('status')).toHaveTextContent(EXPLANATION);
    fireEvent.pointerLeave(area, { pointerType: 'mouse' });
    wait(500);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    fireEvent.pointerEnter(area, { pointerType: 'mouse' });
    wait(500);
    fireEvent.click(trigger());
    fireEvent.pointerLeave(area, { pointerType: 'mouse' });
    wait(500);
    expect(screen.getByRole('status')).toHaveTextContent(EXPLANATION);

    fireEvent.pointerDown(document.body);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('does not open when the mouse only passes by', () => {
    vi.useFakeTimers();
    render(tip());
    const area = trigger().parentElement as HTMLElement;
    fireEvent.pointerEnter(area, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    fireEvent.pointerLeave(area, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
