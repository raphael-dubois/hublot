/**
 * Encodage WAV en TypeScript pur, sans bibliothèque d'enregistrement.
 *
 * Le contrat impose pour les réponses orales un fichier WAV **mono, 16 kHz,
 * PCM 16 bits**. Le micro fournit des échantillons flottants (entre -1 et 1)
 * à la fréquence de la carte son (souvent 44,1 ou 48 kHz) : on les fusionne,
 * on les rééchantillonne à 16 kHz, puis on écrit l'en-tête RIFF de 44 octets
 * suivi des échantillons en entiers 16 bits petit-boutistes.
 */

/** Fréquence d'échantillonnage exigée par le contrat. */
export const TARGET_SAMPLE_RATE = 16_000;

const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** Concatène les morceaux reçus du micro en un seul signal. */
export function mergeChunks(chunks: readonly Float32Array[]): Float32Array {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const merged = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * Change la fréquence d'échantillonnage d'un signal.
 * - Vers le bas (48 kHz → 16 kHz) : moyenne des échantillons de chaque
 *   fenêtre, un filtre passe-bas simple qui limite le repliement de spectre.
 * - Vers le haut (8 kHz → 16 kHz) : interpolation linéaire.
 */
export function resample(
  input: Float32Array,
  inputRate: number,
  outputRate = TARGET_SAMPLE_RATE,
): Float32Array {
  if (inputRate <= 0 || outputRate <= 0) throw new RangeError('Sample rates must be positive');
  if (inputRate === outputRate) return input.slice();

  const ratio = inputRate / outputRate;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);

  if (ratio > 1) {
    for (let i = 0; i < length; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j += 1) sum += input[j] ?? 0;
      output[i] = end > start ? sum / (end - start) : (input[start] ?? 0);
    }
  } else {
    for (let i = 0; i < length; i += 1) {
      const position = i * ratio;
      const left = Math.floor(position);
      const right = Math.min(input.length - 1, left + 1);
      const fraction = position - left;
      output[i] = (input[left] ?? 0) * (1 - fraction) + (input[right] ?? 0) * fraction;
    }
  }
  return output;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Convertit un échantillon flottant en entier 16 bits signé (avec écrêtage). */
export function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

/** Écrit un fichier WAV mono PCM 16 bits complet (en-tête RIFF + données). */
export function encodeWav(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): ArrayBuffer {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true); // taille du fichier moins 8 octets
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // taille du bloc « fmt » pour du PCM
  view.setUint16(20, 1, true); // format 1 = PCM non compressé
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true); // octets par seconde
  view.setUint16(32, BYTES_PER_SAMPLE, true); // octets par trame
  view.setUint16(34, 16, true); // bits par échantillon
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = WAV_HEADER_BYTES;
  for (const sample of samples) {
    view.setInt16(offset, toInt16(sample), true);
    offset += BYTES_PER_SAMPLE;
  }
  return buffer;
}

/** Chaîne complète : morceaux du micro → WAV mono 16 kHz prêt à envoyer. */
export function chunksToWavBlob(chunks: readonly Float32Array[], inputRate: number): Blob {
  const samples = resample(mergeChunks(chunks), inputRate, TARGET_SAMPLE_RATE);
  return new Blob([encodeWav(samples, TARGET_SAMPLE_RATE)], { type: 'audio/wav' });
}

/** Durée en millisecondes d'un WAV produit par `encodeWav`. */
export function wavDurationMs(byteLength: number, sampleRate = TARGET_SAMPLE_RATE): number {
  return Math.round(((byteLength - WAV_HEADER_BYTES) / BYTES_PER_SAMPLE / sampleRate) * 1000);
}
