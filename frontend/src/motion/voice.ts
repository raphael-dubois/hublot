/**
 * Le niveau sonore qui pilote l'orbe : un suiveur d'enveloppe (attaque rapide,
 * relâche lente, comme un VU-mètre) et une voix simulée, pour le Studio et les
 * démonstrations sans micro.
 */
import { clamp, seededRandom } from './math';

/**
 * Rapproche `current` de `target` (0 à 1) en `dt` secondes : vite quand le son
 * monte (`attack`), lentement quand il retombe (`release`), deux constantes de
 * temps en secondes. Évite les à-coups d'une image à l'autre.
 */
export function followLevel(
  current: number,
  target: number,
  dt: number,
  attack = 0.04,
  release = 0.16,
): number {
  const goal = clamp(target);
  const tau = goal > current ? attack : release;
  if (dt <= 0) return clamp(current);
  const k = 1 - Math.exp(-dt / tau);
  return clamp(current + (goal - current) * k);
}

interface Syllable {
  start: number;
  duration: number;
  peak: number;
}

/**
 * Enveloppe de parole réaliste et déterministe : des phrases de 1,5 à 3,5 s
 * séparées de silences, faites de syllabes (environ 5 par seconde) d'intensité
 * variable, avec un petit creux entre les mots. La séquence dure `length`
 * secondes puis recommence.
 */
export function createSpeechEnvelope(seed = 7, length = 30): (t: number) => number {
  const random = seededRandom(seed);
  const syllables: Syllable[] = [];
  let time = 0.2;
  while (time < length - 0.5) {
    const phraseEnd = Math.min(length - 0.5, time + 1.5 + random() * 2);
    const phraseLoudness = 0.65 + random() * 0.35;
    while (time < phraseEnd) {
      const wordSyllables = 1 + Math.floor(random() * 3);
      for (let i = 0; i < wordSyllables && time < phraseEnd; i += 1) {
        const duration = 0.13 + random() * 0.12;
        // Les syllabes accentuées (fin de mot) sont un peu plus fortes.
        const accent = i === wordSyllables - 1 ? 1 : 0.82;
        syllables.push({
          start: time,
          duration,
          peak: phraseLoudness * accent * (0.55 + random() * 0.45),
        });
        time += duration * 0.92;
      }
      time += 0.03 + random() * 0.06;
    }
    time += 0.35 + random() * 0.55;
  }

  return (t: number) => {
    const at = ((t % length) + length) % length;
    let level = 0;
    for (const syllable of syllables) {
      if (syllable.start > at) break;
      const local = (at - syllable.start) / syllable.duration;
      if (local < 0 || local > 1) continue;
      // Attaque brève, décroissance plus douce.
      const shape =
        local < 0.25
          ? Math.sin((local / 0.25) * (Math.PI / 2))
          : Math.cos(((local - 0.25) / 0.75) * (Math.PI / 2));
      level = Math.max(level, syllable.peak * shape * shape);
    }
    return clamp(level);
  };
}
