import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Orb } from './Orb';

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** Le chemin d'une partie de l'orbe (`frame`, `sun`, `check`…). */
function part(container: HTMLElement, name: string): string {
  return container.querySelector(`[data-part="${name}"]`)?.getAttribute('d') ?? '';
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('<Orb>', () => {
  it('is decorative: the caller announces the state in text', () => {
    const { container } = render(<Orb state="speaking" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-state', 'speaking');
    expect(svg).toHaveAttribute('data-variant', 'hublot');
  });

  it('draws its first pose right away, before any animation frame', () => {
    const { container } = render(<Orb state="idle" />);
    expect(part(container, 'frame')).toMatch(/^M/);
    expect(part(container, 'sun')).toMatch(/^M/);
    expect(part(container, 'left-0')).toMatch(/^M/);
    expect(part(container, 'check')).toBe('');
  });

  it('runs one animation loop and stops it when unmounted', () => {
    mockReducedMotion(false);
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 7);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const { container, unmount } = render(<Orb state="thinking" getLevel={() => 0.5} />);
    expect(container.querySelector('svg')).toHaveAttribute('data-motion', 'live');
    expect(request).toHaveBeenCalledTimes(1);
    unmount();
    expect(cancel).toHaveBeenCalledWith(7);
  });

  it('stays still with reduced motion, and shows the settled pose of the state', () => {
    mockReducedMotion(true);
    const request = vi.spyOn(window, 'requestAnimationFrame');
    const { container, rerender } = render(<Orb state="done" tone="day" />);
    expect(container.querySelector('svg')).toHaveAttribute('data-motion', 'still');
    // La réussite : la coche est entière et l'eau s'est retirée.
    expect(part(container, 'check')).toMatch(/^M/);
    expect(part(container, 'left-0')).toBe('');

    rerender(<Orb state="error" tone="day" />);
    expect(part(container, 'check')).toBe('');
    expect(part(container, 'left-0')).toMatch(/^M/);
    expect(container.querySelector('[data-part="sun-warn"]')).toHaveAttribute('opacity', '1');
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps drawing after a change of size, with as many water lines as it can show', () => {
    mockReducedMotion(true);
    const { container, rerender } = render(<Orb size={24} fit="tight" />);
    const lines = () => container.querySelectorAll('[data-part^="water-"]').length;
    const small = lines();
    rerender(<Orb size={240} />);
    expect(lines()).toBeGreaterThan(small);
    expect(part(container, `left-${lines() - 1}`)).toMatch(/^M/);
  });

  it('gives its gradients unique ids', () => {
    const { container } = render(
      <>
        <Orb tone="day" />
        <Orb tone="day" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('defs > [id]')).map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
