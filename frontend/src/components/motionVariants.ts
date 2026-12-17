/**
 * Variantes des micro-interactions, comparées dans le Studio. L'application
 * n'en emploie qu'une par usage (voir DESIGN.md, section 7) : `rise` pour le
 * chargement, `sparks` pour la confirmation, `hesitate` pour l'erreur,
 * `count-sparks` pour la révélation du score.
 */

/** Le soleil dans la bulle du logo (`LogoLoader`). */
export const LOGO_LOADER_VARIANTS = [
  { id: 'rise', label: 'Lever' },
  { id: 'course', label: 'Course' },
  { id: 'glint', label: 'Reflet' },
  { id: 'breath', label: 'Respiration' },
] as const;
export type LogoLoaderVariant = (typeof LOGO_LOADER_VARIANTS)[number]['id'];

/** La coche dessinée (`DrawnCheck`). */
export const CHECK_VARIANTS = [
  { id: 'sparks', label: 'Coche et étincelles' },
  { id: 'ring', label: 'Hublot' },
  { id: 'sun', label: 'Soleil' },
  { id: 'plain', label: 'Coche seule' },
] as const;
export type CheckVariant = (typeof CHECK_VARIANTS)[number]['id'];

/** La révélation du score (`ScoreRing` avec `animate`). */
export const SCORE_REVEALS = [
  { id: 'fill', label: 'Arc seul' },
  { id: 'count', label: 'Compteur' },
  { id: 'count-sparks', label: 'Compteur et éclat' },
] as const;
export type ScoreReveal = (typeof SCORE_REVEALS)[number]['id'];

/** À partir de ce score, la jauge finit sur un éclat Ciré : c'est une réussite. */
export const SCORE_CELEBRATION = 70;
