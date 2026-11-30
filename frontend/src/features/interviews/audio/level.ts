/**
 * Niveau sonore (0 à 1) d'un `AnalyserNode`, pour le vumètre et le hublot.
 */

/** Calcule le niveau RMS du signal courant, amplifié pour la voix parlée. */
export function readLevel(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (const sample of buffer) sum += sample * sample;
  const rms = Math.sqrt(sum / buffer.length);
  // Une voix parlée tourne autour de 0,02 à 0,2 en RMS : on étale cette plage sur 0 à 1.
  return Math.min(1, rms * 6);
}

export function createAnalyser(context: AudioContext): {
  analyser: AnalyserNode;
  buffer: Float32Array<ArrayBuffer>;
} {
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  return { analyser, buffer: new Float32Array(analyser.fftSize) };
}
