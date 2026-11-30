/**
 * Tests de l'encodeur WAV : en-tête RIFF, fréquence d'échantillonnage,
 * nombre d'échantillons, conversion en 16 bits et rééchantillonnage.
 */
import { describe, expect, it } from 'vitest';
import {
  chunksToWavBlob,
  encodeWav,
  mergeChunks,
  resample,
  TARGET_SAMPLE_RATE,
  toInt16,
  wavDurationMs,
} from './wavEncoder';

function ascii(view: DataView, offset: number, length = 4): string {
  return Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('');
}

describe('encodeWav', () => {
  const samples = new Float32Array([0, 0.25, -0.25, 1, -1]);
  const view = new DataView(encodeWav(samples));

  it('writes a valid RIFF/WAVE header', () => {
    expect(ascii(view, 0)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2);
    expect(ascii(view, 8)).toBe('WAVE');
    expect(ascii(view, 12)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(ascii(view, 36)).toBe('data');
  });

  it('declares mono 16-bit PCM at 16 kHz, as the contract requires', () => {
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000); // octets par seconde
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
  });

  it('stores one 16-bit little-endian sample per input sample', () => {
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(view.byteLength).toBe(44 + samples.length * 2);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(toInt16(0.25));
    expect(view.getInt16(48, true)).toBe(toInt16(-0.25));
    expect(view.getInt16(50, true)).toBe(32767);
    expect(view.getInt16(52, true)).toBe(-32768);
  });

  it('clips samples outside [-1, 1]', () => {
    expect(toInt16(2)).toBe(32767);
    expect(toInt16(-3)).toBe(-32768);
  });
});

describe('resample', () => {
  it('turns one second at 48 kHz into 16 000 samples', () => {
    expect(resample(new Float32Array(48_000), 48_000)).toHaveLength(16_000);
  });

  it('turns one second at 44.1 kHz into 16 000 samples', () => {
    expect(resample(new Float32Array(44_100), 44_100)).toHaveLength(16_000);
  });

  it('keeps a constant signal constant when downsampling', () => {
    const output = resample(new Float32Array(4_800).fill(0.5), 48_000);
    expect(output.every((s) => Math.abs(s - 0.5) < 1e-6)).toBe(true);
  });

  it('interpolates when upsampling', () => {
    const output = resample(new Float32Array([0, 1]), 8_000, 16_000);
    expect(Array.from(output)).toEqual([0, 0.5, 1, 1]);
  });

  it('returns a copy when the rate already matches', () => {
    const input = new Float32Array([0.1, 0.2]);
    const output = resample(input, TARGET_SAMPLE_RATE);
    expect(output).toEqual(input);
    expect(output).not.toBe(input);
  });
});

describe('chunksToWavBlob', () => {
  it('merges the chunks and produces an audio/wav blob at 16 kHz', async () => {
    const chunks = [new Float32Array(24_000), new Float32Array(24_000)];
    expect(mergeChunks(chunks)).toHaveLength(48_000);

    const blob = chunksToWavBlob(chunks, 48_000);

    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 16_000 * 2);
    const view = new DataView(await blob.arrayBuffer());
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(wavDurationMs(blob.size)).toBe(1000);
  });
});
