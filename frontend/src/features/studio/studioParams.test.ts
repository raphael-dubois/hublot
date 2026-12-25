import { describe, expect, it } from 'vitest';
import { readStudioParams } from './studioParams';

describe('readStudioParams', () => {
  it('starts from sensible defaults', () => {
    expect(readStudioParams(new URLSearchParams())).toEqual({
      state: 'idle',
      variant: 'hublot',
      tone: 'night',
      size: 200,
      level: 0.5,
      voice: false,
      solo: false,
      tour: false,
    });
  });

  it('reads a shared view', () => {
    const params = readStudioParams(
      new URLSearchParams(
        'state=thinking&variant=dusk&tone=day&size=240&level=0.8&voice=1&solo=1&tour=1',
      ),
    );
    expect(params).toEqual({
      state: 'thinking',
      variant: 'dusk',
      tone: 'day',
      size: 240,
      level: 0.8,
      voice: true,
      solo: true,
      tour: true,
    });
  });

  it('ignores unknown values and bounds the numbers', () => {
    const params = readStudioParams(
      new URLSearchParams('state=sleeping&variant=nope&tone=dusk&size=9000&level=3'),
    );
    expect(params).toMatchObject({
      state: 'idle',
      variant: 'hublot',
      tone: 'night',
      size: 320,
      level: 1,
    });
    expect(readStudioParams(new URLSearchParams('size=abc')).size).toBe(200);
  });
});
