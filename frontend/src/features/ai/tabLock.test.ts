/**
 * Un seul onglet à la fois : verrou du navigateur, ou jeton partagé quand il
 * manque (jsdom ne l'a pas : ces tests passent par le repli).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlyOneTab, wait } from './tabLock';

const never = new AbortController().signal;

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('onlyOneTab', () => {
  it('runs one task at a time, then lets the next one in', async () => {
    vi.useFakeTimers();
    const journal: string[] = [];
    const task = (name: string) => async () => {
      journal.push(`${name} starts`);
      await wait(500, never);
      journal.push(`${name} ends`);
    };
    const both = Promise.all([onlyOneTab(never, task('a')), onlyOneTab(never, task('b'))]);
    await vi.advanceTimersByTimeAsync(3_000);
    await both;
    expect(journal).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
  });

  it('gives the place back after an error, and after a closed tab', async () => {
    vi.useFakeTimers();
    await expect(onlyOneTab(never, () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom',
    );
    await expect(onlyOneTab(never, () => Promise.resolve('next'))).resolves.toBe('next');

    // Un onglet fermé pendant sa lecture ne rend rien : son jeton expire.
    void onlyOneTab(never, () => new Promise(() => {}));
    const later = onlyOneTab(never, () => Promise.resolve('later'));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await expect(later).resolves.toBe('later');
  });

  it('stops waiting when it is no longer needed', async () => {
    vi.useFakeTimers();
    void onlyOneTab(never, () => new Promise(() => {}));
    const controller = new AbortController();
    const task = vi.fn(() => Promise.resolve('read'));
    const waiting = onlyOneTab(controller.signal, task);
    controller.abort();
    await expect(waiting).resolves.toBeUndefined();
    expect(task).not.toHaveBeenCalled();
  });

  it('uses the lock of the browser when there is one', async () => {
    const request = vi.fn((_name: string, _options: LockOptions, task: () => unknown) => task());
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(onlyOneTab(never, () => Promise.resolve('read'))).resolves.toBe('read');
    expect(request).toHaveBeenCalledOnce();
    expect(localStorage).toHaveLength(0);
  });
});
