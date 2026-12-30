import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaveTo } from './navigation';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('leaveTo', () => {
  it('goes to a web page, and never runs code', () => {
    const replace = vi.fn();
    vi.stubGlobal('location', { replace });
    leaveTo('https://claude.ai/callback?code=a');
    leaveTo('http://localhost:3118/callback?code=a');
    leaveTo('javascript:alert(1)');
    leaveTo('data:text/html,<p>');
    expect(replace.mock.calls).toEqual([
      ['https://claude.ai/callback?code=a'],
      ['http://localhost:3118/callback?code=a'],
    ]);
  });
});
