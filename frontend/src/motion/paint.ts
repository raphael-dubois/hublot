/**
 * Écrit les attributs d'un SVG animé, image après image, sans passer par
 * React : chaque pièce est retrouvée par son `data-part`, et un attribut n'est
 * réécrit que s'il a changé depuis la dernière image.
 */
export type Painter = (part: string, attribute: string, value: string | number) => void;

export function createPainter(svg: SVGSVGElement): Painter {
  const parts = new Map<string, Element | null>();
  const written = new Map<string, string>();
  return (part, attribute, value) => {
    const key = `${part} ${attribute}`;
    const text = typeof value === 'number' ? String(Math.round(value * 100) / 100) : value;
    if (written.get(key) === text) return;
    written.set(key, text);
    let element = parts.get(part);
    if (element === undefined) {
      element = svg.querySelector(`[data-part="${part}"]`);
      parts.set(part, element);
    }
    element?.setAttribute(attribute, text);
  };
}
