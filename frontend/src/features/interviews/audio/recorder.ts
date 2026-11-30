/**
 * Enregistrement d'une réponse orale, sans bibliothèque :
 * `getUserMedia` (annulation d'écho, réduction de bruit) → `AudioContext` →
 * `AudioWorklet` qui collecte les échantillons → rééchantillonnage à 16 kHz
 * et encodage WAV (`wavEncoder.ts`).
 */
// `no-inline` : le worklet reste un vrai fichier (une URL `data:` peut être bloquée par une CSP stricte).
import workletUrl from './recorderWorklet.js?url&no-inline';
import { createAnalyser, readLevel } from './level';
import { chunksToWavBlob } from './wavEncoder';

export interface RecordedAnswer {
  blob: Blob;
  durationMs: number;
}

/** Erreur levée quand le micro est refusé ou indisponible. */
export class MicrophoneError extends Error {
  readonly reason: 'denied' | 'unavailable';

  constructor(reason: 'denied' | 'unavailable', message: string) {
    super(message);
    this.name = 'MicrophoneError';
    this.reason = reason;
  }
}

type WorkletMessage = { type: 'samples'; samples: Float32Array } | { type: 'flushed' };

/** Contraintes du micro : annulation d'écho et réduction de bruit, en mono. */
export const MICROPHONE_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

/** Demande le micro ; traduit les refus du navigateur en `MicrophoneError`. */
export async function openMicrophone(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError('unavailable', "Ce navigateur ne permet pas d'enregistrer le micro.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia(MICROPHONE_CONSTRAINTS);
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new MicrophoneError('denied', "L'accès au micro a été refusé.");
    }
    throw new MicrophoneError('unavailable', 'Aucun micro utilisable n’a été trouvé.');
  }
}

export class AnswerRecorder {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuffer: Float32Array<ArrayBuffer> | null = null;
  private chunks: Float32Array[] = [];
  private startedAt = 0;
  private flushed: (() => void) | null = null;

  /** Ouvre le micro et commence à collecter les échantillons. */
  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await openMicrophone();
    const context = new AudioContext();
    this.context = context;
    await context.audioWorklet.addModule(workletUrl);
    const source = context.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(context, 'hublot-recorder');
    node.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
      if (event.data.type === 'samples') this.chunks.push(event.data.samples);
      else this.flushed?.();
    };
    const { analyser, buffer } = createAnalyser(context);
    source.connect(analyser);
    source.connect(node);
    // Le nœud doit être relié à la sortie pour être traité ; il n'écrit que du silence.
    node.connect(context.destination);
    this.node = node;
    this.analyser = analyser;
    this.levelBuffer = buffer;
    this.startedAt = performance.now();
  }

  /** Niveau du micro entre 0 et 1 (vumètre, anneaux du hublot). */
  getLevel(): number {
    if (!this.analyser || !this.levelBuffer) return 0;
    return readLevel(this.analyser, this.levelBuffer);
  }

  /** Durée écoulée depuis le début de l'enregistrement. */
  elapsedMs(): number {
    return this.startedAt === 0 ? 0 : performance.now() - this.startedAt;
  }

  /** Arrête l'enregistrement et renvoie le WAV mono 16 kHz. */
  async stop(): Promise<RecordedAnswer> {
    const durationMs = Math.round(this.elapsedMs());
    const sampleRate = this.context?.sampleRate ?? 48_000;
    if (this.node) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 500);
        this.flushed = () => {
          window.clearTimeout(timer);
          resolve();
        };
        this.node?.port.postMessage('flush');
      });
    }
    const blob = chunksToWavBlob(this.chunks, sampleRate);
    await this.dispose();
    return { blob, durationMs };
  }

  /** Libère le micro et le contexte audio sans rien produire. */
  async dispose(): Promise<void> {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.node?.disconnect();
    this.node = null;
    this.analyser = null;
    this.stream = null;
    this.flushed = null;
    this.startedAt = 0;
    const context = this.context;
    this.context = null;
    if (context && context.state !== 'closed') await context.close();
  }
}
