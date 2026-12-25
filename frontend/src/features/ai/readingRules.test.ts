/**
 * Règles de la lecture automatique : l'ordre, et la mémoire qui empêche une
 * annonce de puiser en boucle dans l'offre gratuite de la personne.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfferToRead } from '../../api/applications';
import { ApiError } from '../../api/client';
import {
  forgetAttempts,
  loadAttempts,
  nextOffer,
  readable,
  recordAttempt,
  stopsReading,
} from './readingRules';

const offer = (id: string, updated_at = '2026-12-24T09:00:00Z'): OfferToRead => ({
  id,
  company: id,
  updated_at,
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('nextOffer', () => {
  it('starts with the offers on screen, then keeps the order of the list', () => {
    const offers = [offer('a'), offer('b'), offer('c')];
    expect(nextOffer(offers, {}, [])?.id).toBe('a');
    expect(nextOffer(offers, {}, ['c'])?.id).toBe('c');
    // Deux annonces que l'on compare passent avant les autres.
    expect(nextOffer(offers, {}, ['c', 'b'])?.id).toBe('b');
  });

  it('lets the others go first when an offer has failed', () => {
    const attempts = recordAttempt(offer('a'));
    expect(nextOffer([offer('a'), offer('b')], attempts, [])?.id).toBe('b');
    expect(nextOffer([offer('a')], attempts, [])?.id).toBe('a');
  });

  it('gives an offer two readings a day, even when it is on screen', () => {
    recordAttempt(offer('a'));
    const attempts = recordAttempt(offer('a'));
    expect(readable([offer('a')], attempts)).toEqual([]);
    expect(nextOffer([offer('a')], attempts, ['a'])).toBeUndefined();
  });
});

describe('attempts', () => {
  it('are kept from one visit to the next, for a day', () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T09:00:00Z') });
    recordAttempt(offer('a'));
    vi.setSystemTime(new Date('2026-12-25T08:59:00Z'));
    expect(Object.values(loadAttempts())).toMatchObject([{ count: 1 }]);
    vi.setSystemTime(new Date('2026-12-25T09:01:00Z'));
    expect(loadAttempts()).toEqual({});
  });

  it('start again when the offer changes, or when the person asks', () => {
    recordAttempt(offer('a'));
    const attempts = recordAttempt(offer('a'));
    expect(readable([offer('a', '2026-12-24T10:00:00Z')], attempts)).toHaveLength(1);
    expect(readable([offer('a')], forgetAttempts())).toHaveLength(1);
  });

  it('survive an unreadable storage', () => {
    localStorage.setItem('hublot.offer-readings', '{oops');
    expect(loadAttempts()).toEqual({});
  });
});

describe('stopsReading', () => {
  it('only when every other call would fail too', () => {
    expect(stopsReading(new ApiError(400, 'AI_KEY_INVALID', ''))).toBe(true);
    expect(stopsReading(new ApiError(409, 'AI_NOT_CONFIGURED', ''))).toBe(true);
    expect(stopsReading(new ApiError(503, 'AI_PROVIDER_ERROR', ''))).toBe(false);
    expect(stopsReading(new Error('boom'))).toBe(false);
  });
});
