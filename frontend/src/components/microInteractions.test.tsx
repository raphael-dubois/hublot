/**
 * Les micro-interactions : écran de démarrage (même logo que `LogoMark`),
 * coche des confirmations, trait des erreurs, révélation du score.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import { ToastProvider } from '../design/components/Toast';
import { useToast } from '../design/components/toastContext';
import { FullPageLoader } from './FullPageLoader';
import { LOGO_COLORS, LOGO_GLINT, LOGO_PATHS } from './logoArt';
import { ScoreRing } from './ScoreRing';

describe('the first-load splash', () => {
  const doc = new DOMParser().parseFromString(indexHtml, 'text/html');
  const splash = doc.querySelector('#root .hublot-splash');

  it('draws the very logo of LogoMark, piece by piece', () => {
    expect(splash?.getAttribute('role')).toBe('status');
    const part = (name: string) => splash?.querySelector(`[data-part="${name}"]`);
    for (const name of ['sky', 'sun', 'seaDeep', 'sea', 'bubble'] as const) {
      expect(part(name)?.getAttribute('d')).toBe(LOGO_PATHS[name]);
      expect(part(name)?.getAttribute('fill')).toBe(LOGO_COLORS[name]);
    }
    expect(Number(part('glint')?.getAttribute('width'))).toBe(LOGO_GLINT.width);
    expect(splash?.textContent).toContain('Chargement de Hublot…');
  });

  it('only shows after 200 ms and lets the sun rise once', () => {
    expect(indexHtml).toMatch(/hublot-splash-in 160ms linear 200ms both/);
    expect(indexHtml).toMatch(/prefers-reduced-motion: reduce/);
  });
});

describe('FullPageLoader', () => {
  it('shows the logo loader and says it is loading', () => {
    const { container } = render(<FullPageLoader label="Connexion…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Connexion…');
    expect(container.querySelector('[data-variant="rise"] [data-part="sun"]')).not.toBeNull();
  });
});

function Notify() {
  const toast = useToast();
  return (
    <>
      <button type="button" onClick={() => toast.success('Note enregistrée.')}>
        ok
      </button>
      <button type="button" onClick={() => toast.error('Impossible d’enregistrer.')}>
        ko
      </button>
    </>
  );
}

describe('toasts', () => {
  it('draw a check on a confirmation and a hesitant stroke on an error', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Notify />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'ok' }));
    await user.click(screen.getByRole('button', { name: 'ko' }));
    const success = screen.getByText('Note enregistrée.').parentElement;
    const failure = screen.getByText('Impossible d’enregistrer.').parentElement;
    expect(success?.querySelector('svg[data-variant="sparks"]')).not.toBeNull();
    expect(failure?.querySelector('svg[data-glyph="hesitate"]')).not.toBeNull();
    // Les signes sont décoratifs : le message dit tout.
    expect(success?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('ScoreRing', () => {
  it('shows the final score, whatever the reveal, when nothing animates', () => {
    render(<ScoreRing score={82.4} animate reveal="count-sparks" />);
    expect(screen.getByRole('img', { name: 'Score : 82 sur 100' })).toHaveTextContent('82');
  });

  it('only ends a good score on a burst', () => {
    const { container, rerender } = render(<ScoreRing score={82} animate />);
    expect(container.querySelectorAll('path[pathLength]')).toHaveLength(5);
    rerender(<ScoreRing score={54} animate />);
    expect(container.querySelectorAll('path[pathLength]')).toHaveLength(0);
    rerender(<ScoreRing score={90} animate reveal="count" />);
    expect(container.querySelectorAll('path[pathLength]')).toHaveLength(0);
  });
});
