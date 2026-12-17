/**
 * Lecture de la question du recruteur. Si le backend envoie `question_audio`
 * (WAV en base64), on le décode en `Blob` et on le lit avec un élément
 * `<audio>` relié à un analyseur Web Audio (pour animer l'orbe). Sinon,
 * on lit `question_text` avec la synthèse vocale du navigateur.
 *
 * Le niveau sonore n'est mesuré que dans le premier cas (`levelSource:
 * 'measured'`). La synthèse vocale ne donne pas accès au signal : son niveau
 * n'est qu'une estimation (`'estimated'`), que la salle remplace par une voix
 * simulée réaliste.
 */
import type { Language, QuestionAudio, Turn } from '../../../api/types';
import { speak } from '../../../lib/speech';
import { createAnalyser, readLevel } from './level';

export interface PlaybackHandle {
  /** Résolue à la fin de la lecture, à son interruption ou en cas d'échec. */
  done: Promise<void>;
  stop: () => void;
  getLevel: () => number;
  /** `measured` : niveau lu sur le signal ; `estimated` : approximation sans signal. */
  levelSource: 'measured' | 'estimated';
}

/** Décode un audio base64 du contrat en `Blob` lisible. */
export function base64ToBlob(audio: QuestionAudio): Blob {
  const binary = atob(audio.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: audio.mime_type || 'audio/wav' });
}

function playAudio(audio: QuestionAudio): PlaybackHandle {
  const url = URL.createObjectURL(base64ToBlob(audio));
  const element = new Audio(url);
  let context: AudioContext | null = null;
  let level: (() => number) | null = null;
  try {
    context = new AudioContext();
    const source = context.createMediaElementSource(element);
    const { analyser, buffer } = createAnalyser(context);
    source.connect(analyser);
    analyser.connect(context.destination);
    level = () => readLevel(analyser, buffer);
  } catch {
    // Sans Web Audio, l'audio se lit quand même ; le hublot ondule alors sans mesure.
    context = null;
  }

  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
    element.onended = () => resolve();
    element.onerror = () => resolve();
    void context?.resume();
    element.play().catch(() => resolve());
  }).finally(() => {
    URL.revokeObjectURL(url);
    void context?.close();
  });

  return {
    done,
    stop: () => {
      element.pause();
      finish();
    },
    getLevel: () => (level ? level() : 0.5),
    levelSource: level ? 'measured' : 'estimated',
  };
}

/** Lit la question : audio du backend si présent, synthèse vocale sinon. */
export function playQuestion(turn: Turn, language: Language): PlaybackHandle {
  if (turn.question_audio) return playAudio(turn.question_audio);
  const speech = speak(turn.question_text, language);
  return {
    done: speech.done,
    stop: speech.cancel,
    getLevel: speech.getLevel,
    levelSource: 'estimated',
  };
}
