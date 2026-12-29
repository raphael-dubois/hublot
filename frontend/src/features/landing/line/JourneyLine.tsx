/**
 * La ligne de la page d'accueil : un seul trait, des détours du titre jusqu'au dernier
 * bouton. Le tracé pâle est là d'emblée ; l'encre le suit au rythme du défilement, une
 * lueur Ciré à sa pointe, et le soleil de chaque dessin se lève à son passage.
 *
 * Le trajet est recalculé d'après la place réelle des dessins et du bouton dès que l'un
 * d'eux, ou la page, change de taille. Pendant le défilement, aucun rendu React : les
 * attributs sont écrits directement, et la boucle s'arrête quand la ligne a rejoint le
 * regard. L'encre et la lueur sont coupées d'un dessin au suivant : le navigateur ne
 * repeint que le tronçon qui bouge, pas toute la page.
 *
 * Décorative (`aria-hidden`). Mouvement réduit : la ligne est entière, soleils levés.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../../motion/math';
import { MAX_FRAME_DELTA } from '../../../motion/useFrameLoop';
import { usePrefersReducedMotion } from '../../../motion/usePrefersReducedMotion';
import { type DrawingName, DRAWINGS } from './drawings';
import styles from './JourneyLine.module.css';
import { advance, type Box, buildRoute, reachedAt, type Route, type Section } from './route';

/** Le regard se pose un peu au-dessus du bas de l'écran : c'est là que la ligne s'écrit. */
const EYE = 0.78;
/** Longueur de la lueur, en pixels. */
const GLOW = 120;

/** N'écrit que ce qui change : un attribut récrit à l'identique ferait repeindre. */
function write(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Montre la part de ligne entre `start` et `end`, répartie sur les tronçons. */
function reveal(group: SVGGElement, sections: readonly Section[], start: number, end: number) {
  sections.forEach(({ from, length }, index) => {
    const path = group.children[index];
    if (!path) return;
    const first = clamp(start - from, 0, length);
    const shown = clamp(end - from, 0, length) - first;
    write(path, 'visibility', shown > 0 ? 'visible' : 'hidden');
    if (shown <= 0) return;
    write(path, 'stroke-dasharray', `${shown} ${length}`);
    // Un décalage d'un motif entier, moins `first` : jamais négatif, Safari les lit mal.
    write(path, 'stroke-dashoffset', `${first > 0 ? shown + length - first : 0}`);
  });
}

interface JourneyLineProps {
  /** Le bloc que la ligne traverse ; il contient tous les autres. */
  pageRef: RefObject<HTMLElement | null>;
  detoursRef: RefObject<HTMLElement | null>;
  /** Les places des dessins, dans l'ordre de `drawings`. */
  stepsRef: RefObject<(HTMLElement | null)[]>;
  goalRef: RefObject<HTMLElement | null>;
  drawings: readonly DrawingName[];
}

export function JourneyLine({
  pageRef,
  detoursRef,
  stepsRef,
  goalRef,
  drawings,
}: JourneyLineProps) {
  const [route, setRoute] = useState<Route | null>(null);
  const still = usePrefersReducedMotion();
  const inkRef = useRef<SVGGElement>(null);
  const glowRef = useRef<SVGGElement>(null);
  const sunsRef = useRef<SVGGElement>(null);
  /** Part déjà tracée, de 0 à 1 : elle survit à un changement de taille. */
  const shareRef = useRef(0);

  useEffect(() => {
    const page = pageRef.current;
    if (!page || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => {
      const origin = page.getBoundingClientRect();
      const box = (element: Element): Box => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { x: left - origin.left, y: top - origin.top, width, height };
      };
      const [detours, goal] = [detoursRef.current, goalRef.current];
      const places = drawings.map((name, index) => ({ name, place: stepsRef.current[index] }));
      if (!detours || !goal || origin.width === 0) return;
      setRoute(
        buildRoute({
          width: origin.width,
          detours: box(detours),
          steps: places.flatMap(({ name, place }) =>
            place ? [{ drawing: DRAWINGS[name], box: box(place) }] : [],
          ),
          goal: box(goal),
        }),
      );
    });
    // Le bouton aussi : l'arrivée des polices le rétrécit sans changer la hauteur de la page.
    for (const element of [page, detoursRef.current, ...stepsRef.current, goalRef.current]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [pageRef, detoursRef, stepsRef, goalRef, drawings]);

  // Avant l'affichage : une ligne recalculée ne doit pas clignoter.
  useLayoutEffect(() => {
    const [page, ink, glow, suns] = [
      pageRef.current,
      inkRef.current,
      glowRef.current,
      sunsRef.current,
    ];
    if (still && route && ink) reveal(ink, route.sections, 0, route.length);
    if (still || !route || !page || !ink || !glow || !suns) return undefined;
    const { length, opening, sections } = route;
    let drawn = shareRef.current * length;
    let target = drawn;
    let frame = 0;
    let last: number | null = null;

    const paint = () => {
      shareRef.current = drawn / length;
      reveal(ink, sections, 0, drawn);
      reveal(glow, sections, Math.max(0, drawn - GLOW), drawn);
      write(glow, 'opacity', drawn > length - 2 ? '0' : '1');
      route.suns.forEach((sun, index) => {
        suns.children[index]?.toggleAttribute('data-up', drawn > sun.from);
      });
    };
    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(MAX_FRAME_DELTA, (now - last) / 1000);
      last = now;
      drawn = advance(drawn, target, dt, opening);
      paint();
      frame = drawn === target ? 0 : requestAnimationFrame(tick);
    };
    const follow = () => {
      const bottom = document.documentElement.scrollHeight - 4;
      const eye = window.innerHeight * EYE - page.getBoundingClientRect().top;
      // En bas de la page, tout est tracé, même si le bouton est au-dessus du regard.
      target = window.scrollY + window.innerHeight >= bottom ? length : reachedAt(route, eye);
      if (frame === 0 && drawn !== target) {
        last = null;
        frame = requestAnimationFrame(tick);
      }
    };

    paint();
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    return () => {
      window.removeEventListener('scroll', follow);
      cancelAnimationFrame(frame);
    };
  }, [route, still, pageRef]);

  if (!route) return null;
  return (
    <svg
      className={styles.line}
      data-still={still || undefined}
      aria-hidden="true"
      focusable="false"
    >
      <g ref={sunsRef}>
        {route.suns.map(({ x, y, radius }, index) => (
          <circle key={index} className={styles.sun} data-part="sun" cx={x} cy={y} r={radius} />
        ))}
      </g>
      <path className={styles.trace} data-part="trace" d={route.path} />
      <g ref={inkRef} className={styles.ink} data-part="ink">
        <Sections of={route.sections} />
      </g>
      {!still && (
        <g ref={glowRef} className={styles.glow} data-part="glow">
          <Sections of={route.sections} />
        </g>
      )}
    </svg>
  );
}

function Sections({ of }: { of: readonly Section[] }) {
  return of.map(({ path, length }, index) => <path key={index} d={path} pathLength={length} />);
}
