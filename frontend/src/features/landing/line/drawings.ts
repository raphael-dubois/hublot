/**
 * Les dessins de la page d'accueil, tous faits de la même ligne. Un dessin tient
 * dans une boîte de 400 × 300 : la ligne y entre à gauche et en sort à droite, à
 * hauteur du sol, donc deux dessins se raccordent toujours. Le soleil est le même
 * disque partout ; sa place dit de quoi l'étape parle.
 */
import { type Curve, Pen } from './pen';

export interface Drawing {
  /** Largeur de la boîte ; `ground` : hauteur où la ligne entre et sort. */
  width: number;
  ground: number;
  sun: { x: number; y: number; radius: number };
  curves: readonly Curve[];
}

const WIDTH = 400;
const GROUND = 262;

function drawing(sun: [x: number, y: number, radius: number], pen: Pen): Drawing {
  const [x, y, radius] = sun;
  return { width: WIDTH, ground: GROUND, sun: { x, y, radius }, curves: pen.curves };
}

const start = () => new Pen(0, GROUND);

/** Les pics de la voix : hauteur au-dessus du sol, puis largeur. */
const VOICE: readonly (readonly [height: number, width: number])[] = [
  [-12, 20],
  [36, 22],
  [-22, 24],
  [86, 26],
  [-36, 28],
  [178, 30],
  [-34, 30],
  [118, 28],
  [-26, 26],
  [62, 24],
  [-14, 22],
  [22, 20],
];

function voice(): Pen {
  const pen = start().lineTo(40, GROUND);
  for (const [height, width] of VOICE) {
    const [x, y] = [pen.x, GROUND - height];
    pen.curveTo(x + width * 0.46, pen.y, x + width * 0.54, y, x + width, y);
  }
  const { x, y } = pen;
  return pen.curveTo(x + 14, y, x + 16, GROUND, x + 34, GROUND).lineTo(WIDTH, GROUND);
}

/** Les détours du haut de page : trois boucles, dans une boîte de 500 × 400. */
export const DETOURS: Drawing = {
  width: 500,
  ground: 372,
  sun: { x: 152, y: 160, radius: 52 },
  curves: new Pen(0, 372)
    .curveTo(96, 372, 158, 356, 196, 296)
    .curveTo(254, 206, 246, 84, 158, 84)
    .curveTo(72, 84, 60, 212, 166, 230)
    .curveTo(286, 250, 336, 128, 296, 58)
    .curveTo(268, 12, 202, 44, 232, 112)
    .curveTo(268, 192, 428, 188, 444, 92)
    .curveTo(452, 28, 384, 8, 362, 58)
    .curveTo(330, 132, 402, 196, 402, 282)
    .curveTo(402, 344, 430, 372, 500, 372).curves,
};

export const DRAWINGS = {
  /** Une annonce, et la loupe qui la lit. */
  offer: drawing(
    [246, 152, 50],
    start()
      .through(
        [
          [74, GROUND],
          [74, 28],
          [214, 28],
          [214, 92],
        ],
        10,
      )
      .arc(246, 152, 68, 242, 765)
      .lineTo(348, 250)
      .curveTo(356, 259, 362, GROUND, 374, GROUND)
      .lineTo(WIDTH, GROUND),
  ),
  /** Un avion en papier, après sa boucle. */
  application: drawing(
    [298, 84, 46],
    start()
      .curveTo(70, 262, 120, 250, 140, 206)
      .curveTo(158, 164, 128, 132, 100, 146)
      .curveTo(66, 164, 92, 214, 146, 200)
      .curveTo(176, 192, 196, 178, 214, 160)
      .through(
        [
          [348, 44],
          [196, 106],
          [240, 132],
          [348, 44],
          [270, 196],
          [240, 132],
        ],
        3,
      )
      .curveTo(262, 186, 300, 262, WIDTH, GROUND),
  ),
  /** Une voix qui répond. */
  practice: drawing([214, 88, 38], voice()),
  /** Deux chaises face à face. */
  interview: drawing(
    [200, 74, 34],
    start().through(
      [
        [58, GROUND],
        [44, 64],
        [66, 60],
        [80, 166],
        [146, 166],
        [154, GROUND],
        [246, GROUND],
        [254, 166],
        [320, 166],
        [334, 60],
        [356, 64],
        [342, GROUND],
        [WIDTH, GROUND],
      ],
      10,
    ),
  ),
  /** Des marches, et le palier suivant. */
  skills: drawing(
    [330, 44, 32],
    start().through(
      [
        [64, GROUND],
        [64, 214],
        [128, 214],
        [128, 168],
        [192, 168],
        [192, 122],
        [256, 122],
        [256, 78],
        [366, 78],
        [366, GROUND],
        [WIDTH, GROUND],
      ],
      8,
    ),
  ),
  /** Un carnet ouvert. */
  journal: drawing(
    [286, 92, 38],
    start()
      .lineTo(56, GROUND)
      .lineTo(56, 104)
      .curveTo(100, 78, 162, 80, 200, 112)
      .lineTo(200, 266)
      .curveTo(162, 236, 100, 234, 56, 258)
      .curveTo(100, 234, 162, 236, 200, 266)
      .curveTo(238, 236, 300, 234, 344, 258)
      .lineTo(344, 104)
      .curveTo(300, 78, 238, 80, 200, 112)
      .curveTo(238, 80, 300, 78, 344, 104)
      .lineTo(344, GROUND)
      .lineTo(WIDTH, GROUND),
  ),
  /** Un sommet, et son drapeau. */
  raise: drawing(
    [96, 104, 36],
    start()
      .lineTo(36, GROUND)
      .through(
        [
          [128, 146],
          [160, 182],
          [236, 70],
          [236, 14],
          [286, 30],
          [236, 48],
          [236, 70],
          [272, 124],
          [296, 108],
          [372, GROUND],
          [WIDTH, GROUND],
        ],
        6,
      ),
  ),
} as const satisfies Record<string, Drawing>;

export type DrawingName = keyof typeof DRAWINGS;
