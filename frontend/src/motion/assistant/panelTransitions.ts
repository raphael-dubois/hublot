/**
 * Ouverture et fermeture d'un panneau qui naît d'un bouton rond : la fenêtre
 * ou la colonne de Hublot AI, l'assistant, qui sort de sa bulle. API Web
 * Animations, aucune dépendance, aucun React : les éléments sont donnés par
 * l'appelant (proposition pour la PR #57, essayée dans le Studio).
 *
 * - `morph` (« Métamorphose ») : le bouton rond grandit en panneau (découpe
 *   circulaire qui s'agrandit depuis le bouton) : la surface est opaque dès
 *   la première image, et la bulle glisse du bouton jusqu'à l'en-tête ;
 * - `trace` (« Tracé ») : le trait part du bouton et dessine le contour du
 *   panneau, qui se remplit ensuite (idée retenue d'une étude vidéo) ;
 * - `horizon` (« Horizon », celle de l'application) : une ligne d'horizon se
 *   trace à la hauteur du bouton, puis s'ouvre en panneau, vers le haut et
 *   vers le bas : la surface est opaque dès la première image ;
 * - `tide` (« Marée ») : le panneau monte doucement en apparaissant.
 *
 * La fermeture rejoue l'ouverture à l'envers. Mouvement réduit : rien ne
 * bouge, le panneau apparaît et disparaît d'un coup.
 */
/** Les quatre ouvertures. */
export type PanelTransition = 'morph' | 'trace' | 'horizon' | 'tide';

export interface PanelTargets {
  /** Le panneau : la fenêtre, la colonne ou le plein écran. */
  panel: HTMLElement;
  /** Le bouton flottant d'où il naît. */
  launcher?: HTMLElement | null;
  /** La bulle de l'en-tête, qui vient du bouton (Métamorphose). */
  orb?: HTMLElement | null;
  /** Le contenu (titre, messages, saisie), qui apparaît en dernier. */
  content?: readonly HTMLElement[];
  /** Le chemin SVG du contour (Tracé). */
  outline?: SVGPathElement | null;
  /** La ligne d'horizon (Horizon). */
  horizon?: HTMLElement | null;
}

const EASE_TIDE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';

/** Durées d'ouverture, en millisecondes ; la fermeture est un peu plus vive. */
export const OPEN_DURATION: Record<PanelTransition, number> = {
  morph: 520,
  trace: 760,
  horizon: 620,
  tide: 320,
};
const CLOSING = 0.75;

function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** Centre d'un élément dans le repère d'un autre. */
function centerIn(element: HTMLElement, frame: DOMRect) {
  const rect = element.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - frame.left,
    y: rect.top + rect.height / 2 - frame.top,
    width: rect.width,
  };
}

/**
 * Contour d'un rectangle arrondi qui commence et finit au coin le plus
 * proche du bouton (en bas à droite) : le trait semble sortir du bouton.
 */
export function outlinePath(width: number, height: number, radius = 10): string {
  const r = Math.max(0, radius);
  const w = Math.max(width, 2 * r);
  const h = Math.max(height, 2 * r);
  return [
    `M${w} ${h - r}`,
    `V${r}`,
    `A${r} ${r} 0 0 0 ${w - r} 0`,
    `H${r}`,
    `A${r} ${r} 0 0 0 0 ${r}`,
    `V${h - r}`,
    `A${r} ${r} 0 0 0 ${r} ${h}`,
    `H${w - r}`,
    `A${r} ${r} 0 0 0 ${w} ${h - r}`,
  ].join('');
}

/** Les éléments que la transition anime, retrouvés par leurs repères. */
export function panelTargets(panel: HTMLElement, launcher: HTMLElement | null): PanelTargets {
  return {
    panel,
    launcher,
    orb: panel.querySelector<HTMLElement>('[data-panel-mark]'),
    content: Array.from(panel.querySelectorAll<HTMLElement>('[data-panel-content]')),
    outline: panel.querySelector<SVGPathElement>('[data-panel-outline]'),
    horizon: panel.querySelector<HTMLElement>('[data-panel-horizon]'),
  };
}

function cancelAll(targets: PanelTargets) {
  for (const element of [
    targets.panel,
    targets.orb,
    ...(targets.content ?? []),
    targets.outline,
    targets.horizon,
  ]) {
    // Sans l'API Web Animations (jsdom), il n'y a rien à annuler.
    if (element && typeof element.getAnimations === 'function') {
      element.getAnimations().forEach((animation) => animation.cancel());
    }
  }
}

/** Une animation qui se joue à l'endroit (ouverture) ou à l'envers (fermeture). */
function run(
  element: Element | null | undefined,
  keyframes: Keyframe[],
  options: { duration: number; delay?: number; easing?: string },
  closing: boolean,
): Animation | null {
  if (!element || typeof element.animate !== 'function') return null;
  const scale = closing ? CLOSING : 1;
  const animation = element.animate(keyframes, {
    duration: options.duration * scale,
    delay: (options.delay ?? 0) * scale,
    easing: options.easing ?? EASE_TIDE,
    fill: 'both',
    direction: closing ? 'reverse' : 'normal',
  });
  return animation;
}

/** Vrai si la transition peut se jouer : API présente et mouvement non réduit. */
export function canAnimate(panel: Element, reducedMotion: boolean): boolean {
  return !reducedMotion && typeof panel.animate === 'function';
}

/**
 * Joue la transition. La promesse se résout à la fin ; à l'ouverture, les
 * animations sont alors retirées (le panneau garde ses styles normaux), à la
 * fermeture elles restent figées jusqu'à ce que l'appelant ferme le panneau.
 */
export async function playPanelTransition(
  variant: PanelTransition,
  direction: 'open' | 'close',
  targets: PanelTargets,
  reducedMotion: boolean,
): Promise<void> {
  cancelAll(targets);
  if (reducedMotion || typeof targets.panel.animate !== 'function') return;

  const closing = direction === 'close';
  const { panel } = targets;
  const frame = panel.getBoundingClientRect();
  const duration = OPEN_DURATION[variant];
  const paper = token('--paper', '#ffffff');
  // Le rayon du panneau : 10 px pour la fenêtre, 0 pour la colonne et le plein écran.
  const radius = Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0;
  const animations: (Animation | null)[] = [];

  if (variant === 'morph') {
    const from = targets.launcher
      ? centerIn(targets.launcher, frame)
      : { x: frame.width - 28, y: frame.height - 28, width: 56 };
    const reach = Math.hypot(
      Math.max(from.x, frame.width - from.x),
      Math.max(from.y, frame.height - from.y),
    );
    const at = `at ${from.x}px ${from.y}px`;
    animations.push(
      run(
        panel,
        [
          { clipPath: `circle(${from.width / 2}px ${at})` },
          { clipPath: `circle(${reach}px ${at})` },
        ],
        { duration },
        closing,
      ),
    );
    if (targets.orb) {
      const orb = centerIn(targets.orb, frame);
      const scale = orb.width > 0 ? from.width / orb.width : 1;
      animations.push(
        run(
          targets.orb,
          [
            { transform: `translate(${from.x - orb.x}px, ${from.y - orb.y}px) scale(${scale})` },
            { transform: 'none' },
          ],
          { duration: duration + 60 },
          closing,
        ),
      );
    }
    for (const element of targets.content ?? []) {
      animations.push(
        run(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 220 }, closing),
      );
    }
  }

  if (variant === 'trace') {
    if (targets.outline) {
      targets.outline.setAttribute('d', outlinePath(frame.width, frame.height, radius));
      animations.push(
        run(
          targets.outline,
          [
            { strokeDashoffset: 1, opacity: 1 },
            { strokeDashoffset: 0, opacity: 1, offset: 0.7 },
            { strokeDashoffset: 0, opacity: 0 },
          ],
          { duration },
          closing,
        ),
      );
    }
    animations.push(
      run(
        panel,
        [
          { backgroundColor: 'transparent', boxShadow: 'none' },
          { backgroundColor: 'transparent', boxShadow: 'none', offset: 0.45 },
          { backgroundColor: paper },
        ],
        { duration, easing: 'linear' },
        closing,
      ),
    );
    for (const element of targets.content ?? []) {
      animations.push(
        run(
          element,
          [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }],
          { duration },
          closing,
        ),
      );
    }
  }

  if (variant === 'horizon') {
    // La ligne passe par le bouton ; sans lui, par le milieu du panneau.
    const middle = targets.launcher ? centerIn(targets.launcher, frame).y : frame.height / 2;
    const y = Math.min(Math.max(middle, 1), Math.max(1, frame.height - 1));
    const closed = `inset(${y - 1}px 0px ${frame.height - y - 1}px 0px round 1px)`;
    if (targets.horizon) targets.horizon.style.top = `${y}px`;
    animations.push(
      run(
        targets.horizon,
        [
          { transform: 'scaleX(0)', opacity: 1 },
          { transform: 'scaleX(1)', opacity: 1, offset: 0.35 },
          { transform: 'scaleX(1)', opacity: 0 },
        ],
        { duration },
        closing,
      ),
    );
    animations.push(
      run(
        panel,
        [
          { clipPath: closed },
          { clipPath: closed, offset: 0.3 },
          { clipPath: `inset(0px 0px 0px 0px round ${radius}px)` },
        ],
        { duration },
        closing,
      ),
    );
    for (const element of targets.content ?? []) {
      animations.push(
        run(
          element,
          [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }],
          { duration },
          closing,
        ),
      );
    }
  }

  if (variant === 'tide') {
    animations.push(
      run(
        panel,
        [
          { transform: 'translateY(1.5rem)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration },
        closing,
      ),
    );
  }

  const running = animations.filter((animation): animation is Animation => animation !== null);
  await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  if (!closing) running.forEach((animation) => animation.cancel());
}
