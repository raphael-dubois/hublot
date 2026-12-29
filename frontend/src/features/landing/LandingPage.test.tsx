/**
 * La page d'accueil : ce qu'elle propose selon qu'on est connecté ou non, et la ligne,
 * décorative, qui se trace au défilement ou d'un coup quand le mouvement est réduit.
 */
import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { LandingPage } from './LandingPage';

describe('LandingPage content', () => {
  it('leads a visitor to registration and login', async () => {
    renderWithProviders(<LandingPage />);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      "Votre parcours n'est pas une ligne droite.",
    );
    const main = within(screen.getByRole('main'));
    for (const link of main.getAllByRole('link', { name: 'Créer mon compte' })) {
      expect(link).toHaveAttribute('href', '/register');
    }
    expect(main.getAllByRole('link', { name: "J'ai déjà un compte" })).toHaveLength(2);
    expect(main.getAllByRole('listitem')).toHaveLength(7);
    expect(main.getByText(/votre propre clé Gemini/)).toBeInTheDocument();
  });

  it('leads a signed-in person to their space', async () => {
    await loginAsDemo();
    renderWithProviders(<LandingPage />);

    const links = await screen.findAllByRole('link', { name: 'Ouvrir mon espace' });
    expect(links).toHaveLength(3);
    for (const link of links) expect(link).toHaveAttribute('href', '/app');
    expect(screen.queryByRole('link', { name: /compte/ })).not.toBeInTheDocument();
  });

  it('shows the logo once', async () => {
    const { container } = renderWithProviders(<LandingPage />);
    await screen.findByRole('heading', { level: 1 });
    expect(container.querySelectorAll('[data-part="bubble"]')).toHaveLength(1);
  });
});

describe('LandingPage line', () => {
  let reduced = false;
  let frames: FrameRequestCallback[] = [];
  let goalWidth = 200;
  let observed = new Map<Element, () => void>();

  /** Joue les images demandées, comme un écran à 60 Hz. */
  function play(seconds: number) {
    act(() => {
      for (let i = 0; i < seconds * 60; i += 1) {
        const due = frames;
        frames = [];
        for (const frame of due) frame(i * (1000 / 60));
      }
    });
  }

  beforeEach(() => {
    reduced = false;
    frames = [];
    goalWidth = 200;
    observed = new Map();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly notify: () => void;
        constructor(notify: () => void) {
          this.notify = notify;
        }
        observe(element: Element) {
          observed.set(element, this.notify);
          this.notify();
        }
        disconnect() {}
      },
    );
    // jsdom ne met rien en page : chaque étape est posée 400 px sous la précédente.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const step = this.closest('li');
      if (step) {
        const index = [...step.parentElement!.children].indexOf(step);
        return new DOMRect(index % 2 === 0 ? 700 : 100, 900 + index * 400, 400, 300);
      }
      if (this.tagName === 'SPAN') return new DOMRect(600 - goalWidth / 2, 4000, goalWidth, 56);
      if (this.querySelector('main')) return new DOMRect(0, -window.scrollY, 1200, 4300);
      return new DOMRect(600, 100, 500, 400);
    });
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(4300);
    vi.stubGlobal('scrollY', 0);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const part = (container: Element, name: string) =>
    container.querySelector(`[data-part="${name}"]`);
  const raised = (container: Element) => container.querySelectorAll('[data-up]').length;

  it('draws the hero, then follows the scroll down to the button', async () => {
    const { container } = renderWithProviders(<LandingPage />);
    await screen.findByRole('heading', { level: 1 });
    expect(part(container, 'trace')?.closest('svg')).toHaveAttribute('aria-hidden', 'true');

    play(6);
    const inks = [...part(container, 'ink')!.children];
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    const drawn = () =>
      sum(
        inks
          .filter((ink) => ink.getAttribute('visibility') === 'visible')
          .map((ink) => parseFloat(ink.getAttribute('stroke-dasharray')!)),
      );
    const length = sum(inks.map((ink) => Number(ink.getAttribute('pathLength'))));
    const hero = drawn();
    expect(hero).toBeGreaterThan(1000);
    expect(hero).toBeLessThan(length / 2);
    const first = raised(container);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThan(8);

    vi.stubGlobal('scrollY', 4300 - window.innerHeight);
    act(() => void window.dispatchEvent(new Event('scroll')));
    play(8);
    expect(drawn()).toBeCloseTo(length);
    expect(raised(container)).toBe(8);
    expect(part(container, 'glow')).toHaveAttribute('opacity', '0');
    // Arrivée : plus aucune image demandée, la boucle dort.
    expect(frames).toHaveLength(0);
  });

  it('goes around the button again when only the button changes size', async () => {
    const { container } = renderWithProviders(<LandingPage />);
    await screen.findByRole('heading', { level: 1 });
    const goal = [...observed.keys()].find((element) => element.tagName === 'SPAN');
    const before = part(container, 'trace')!.getAttribute('d');

    goalWidth = 168;
    act(() => observed.get(goal!)?.());
    expect(part(container, 'trace')!.getAttribute('d')).not.toBe(before);
  });

  it('is complete at once when motion is reduced', async () => {
    reduced = true;
    const { container } = renderWithProviders(<LandingPage />);
    await screen.findByRole('heading', { level: 1 });

    const inks = [...part(container, 'ink')!.children];
    expect(inks).toHaveLength(9);
    for (const ink of inks) {
      expect(ink).toHaveAttribute('visibility', 'visible');
      const [shown] = ink.getAttribute('stroke-dasharray')!.split(' ');
      expect(shown).toBe(ink.getAttribute('pathLength'));
    }
    expect(part(container, 'glow')).not.toBeInTheDocument();
    expect(part(container, 'ink')!.closest('svg')).toHaveAttribute('data-still');
    expect(frames).toHaveLength(0);
  });
});
