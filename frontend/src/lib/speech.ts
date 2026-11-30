/**
 * Lecture à voix haute avec la synthèse vocale du navigateur
 * (`window.speechSynthesis`), utilisée quand le backend n'envoie pas d'audio
 * (`question_audio: null`, notamment en mode démo).
 *
 * Fournit aussi un niveau sonore approximatif pour animer le hublot : la
 * synthèse vocale ne donne pas accès au signal, mais elle signale chaque mot
 * (`boundary`) ; on en tire une pulsation qui suit le rythme de la phrase.
 */
import type { Language } from '../api/types';
import { platform } from '../platform';

export interface SpeechHandle {
  /** Résolue à la fin de la lecture (ou à son interruption). */
  done: Promise<void>;
  /** Interrompt la lecture. */
  cancel: () => void;
  /** Niveau entre 0 et 1, lu à chaque image par le hublot. */
  getLevel: () => number;
}

const LOCALES: Record<Language, string> = { fr: 'fr-FR', en: 'en-US' };

function pickVoice(language: Language): SpeechSynthesisVoice | undefined {
  const locale = LOCALES[language];
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === locale && v.localService) ??
    voices.find((v) => v.lang === locale) ??
    voices.find((v) => v.lang.startsWith(language))
  );
}

/** Vrai si la synthèse vocale est disponible sur cette plateforme. */
export function canSpeak(): boolean {
  return platform.supportsSpeechSynthesis;
}

/** Lit `text` dans la langue de l'entretien. Sans synthèse vocale, se résout aussitôt. */
export function speak(text: string, language: Language): SpeechHandle {
  if (!canSpeak()) {
    return { done: Promise.resolve(), cancel: () => undefined, getLevel: () => 0 };
  }
  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = LOCALES[language];
  const voice = pickVoice(language);
  if (voice) utterance.voice = voice;
  utterance.rate = 1;

  let lastBoundary = 0;
  let sawBoundary = false;
  let speaking = false;
  const startedAt = performance.now();
  let finish: () => void = () => undefined;

  const done = new Promise<void>((resolve) => {
    let settled = false;
    const timers: number[] = [];
    finish = () => {
      if (settled) return;
      settled = true;
      speaking = false;
      timers.forEach((t) => window.clearTimeout(t));
      resolve();
    };
    utterance.onstart = () => {
      speaking = true;
    };
    utterance.onboundary = () => {
      sawBoundary = true;
      lastBoundary = performance.now();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    // Garde-fous : certains navigateurs (sans voix, en mode headless) ne lisent
    // rien et n'émettent jamais « end » ; d'autres restent bloqués en cours de phrase.
    timers.push(
      window.setTimeout(() => {
        if (!speaking) finish();
      }, 2500),
      window.setTimeout(finish, 5000 + text.length * 120),
    );
  });

  synth.speak(utterance);

  return {
    done,
    cancel: () => {
      synth.cancel();
      finish();
    },
    getLevel: () => {
      if (!speaking) return 0;
      const now = performance.now();
      if (sawBoundary) return 0.3 + 0.7 * Math.exp(-(now - lastBoundary) / 220);
      // Pas d'événement de mot (certains navigateurs) : rythme synthétique.
      const s = (now - startedAt) / 1000;
      return 0.45 + 0.35 * Math.abs(Math.sin(s * 5.1)) * Math.abs(Math.sin(s * 1.7));
    },
  };
}
