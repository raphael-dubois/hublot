import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeechMark } from './SpeechMark';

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

const part = (container: HTMLElement, name: string) =>
  container.querySelector(`[data-part="${name}"]`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('<SpeechMark>', () => {
  it('is decorative: the caller announces the state in text', () => {
    const { container } = render(<SpeechMark state="speaking" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-state', 'speaking');
  });

  it('draws the bubble and its three lines right away', () => {
    const { container } = render(<SpeechMark />);
    for (const name of ['frame', 'frame-lit', 'row-0', 'row-1', 'row-2']) {
      expect(part(container, name)?.getAttribute('d')).toMatch(/^M/);
    }
    expect(part(container, 'check')).toHaveAttribute('d', '');
  });

  it('runs one animation loop and stops it when unmounted', () => {
    mockReducedMotion(false);
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 7);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const { container, unmount } = render(<SpeechMark state="thinking" />);
    expect(container.querySelector('svg')).toHaveAttribute('data-motion', 'live');
    expect(request).toHaveBeenCalledTimes(1);
    unmount();
    expect(cancel).toHaveBeenCalledWith(7);
  });

  it('stays still with reduced motion, and shows the settled pose of the state', () => {
    mockReducedMotion(true);
    const request = vi.spyOn(window, 'requestAnimationFrame');
    const { container, rerender } = render(<SpeechMark state="done" />);
    expect(container.querySelector('svg')).toHaveAttribute('data-motion', 'still');
    // La réussite : la coche est entière et le texte s'est retiré.
    expect(part(container, 'check')?.getAttribute('d')).toMatch(/^M/);
    expect(part(container, 'row-0')).toHaveAttribute('d', '');

    rerender(<SpeechMark state="error" />);
    expect(part(container, 'check')).toHaveAttribute('d', '');
    expect(part(container, 'row-warn')).toHaveAttribute('opacity', '1');
    expect(part(container, 'frame-lit')).toHaveAttribute('opacity', '0');
    expect(request).not.toHaveBeenCalled();
  });
});
