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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('<Orb>', () => {
  it('is decorative: the caller announces the state in text', () => {
    const { container } = render(<Orb state="speaking" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-state', 'speaking');
    expect(svg).toHaveAttribute('data-variant', 'wave');
  });

  it('draws its first pose right away, before any animation frame', () => {
    const { container } = render(<Orb state="idle" />);
    const paths = Array.from(container.querySelectorAll('path')).map((p) => p.getAttribute('d'));
    expect(paths.some((d) => d?.startsWith('M'))).toBe(true);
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
    const { container, rerender } = render(<Orb state="done" variant="loops" tone="day" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('data-motion', 'still');
    // Trait devant la forme : le second chemin `.stroke` (le premier est derrière).
    const stroke = () => container.querySelectorAll('path.stroke')[1]?.getAttribute('d');
    const check = stroke();
    expect(check).toMatch(/^M/);
    rerender(<Orb state="error" variant="loops" tone="day" />);
    expect(stroke()).not.toBe(check);
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps a readable stroke at small sizes', () => {
    const { container } = render(<Orb size={24} />);
    const width = Number(
      container.querySelector('path[stroke-width]')?.getAttribute('stroke-width'),
    );
    // 1,75 px à l'écran : 1,75 × 200 / 24 unités du viewBox.
    expect(width * (24 / 200)).toBeCloseTo(1.75);
  });

  it('gives its clip path a unique id', () => {
    const { container } = render(
      <>
        <Orb tone="day" />
        <Orb tone="day" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('clipPath')).map((clip) => clip.id);
    expect(new Set(ids).size).toBe(2);
  });
});
